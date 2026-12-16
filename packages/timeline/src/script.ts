import type { Diagnostic } from "./diagnostics";
import type { Cue, TimedWord } from "./schema";

export type ScriptWord = {
  text: string;
  /** Lowercase letters and digits only, for matching against what was spoken. */
  norm: string;
  line: number;
};

export type ScriptMarker = {
  id: string;
  wordIndex: number;
  line: number;
  /** Values for params that follow cues: `Brazil{focus=BR}`. */
  cue?: Cue;
};

export type ParsedScript = {
  words: ScriptWord[];
  markers: ScriptMarker[];
  diagnostics: Diagnostic[];
};

export const normalizeWord = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

const TOKEN =
  /\{([^{}\n]*)\}|\[[^\]]*\]\([^)]*\)|\[[^\]]*\]|<!--[\s\S]*?-->|[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

const TAG_ITEM =
  /#([A-Za-z0-9_-]+)|([A-Za-z_][A-Za-z0-9_.-]*)=("([^"]*)"|[^\s"]+)|(\S+)/g;

/** A bare cue value is a number, true, false or null when it reads as one, else text. */
const cueValue = (raw: string): unknown => {
  if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
  if (raw === "true" || raw === "false") return raw === "true";
  if (raw === "null") return null;
  return raw;
};

/** `#id focus=BR label="São Paulo"` → its id and cue; `bad` lists what could not be read. */
const readTag = (body: string) => {
  let id: string | undefined;
  const cue: Cue = {};
  const bad: string[] = [];
  for (const m of body.matchAll(TAG_ITEM)) {
    if (m[1]) id = m[1];
    else if (m[2])
      cue[m[2]] = m[4] !== undefined ? m[4] : cueValue(m[3] as string);
    else if (m[5]) bad.push(m[5]);
  }
  return { id, cue: Object.keys(cue).length ? cue : undefined, bad };
};

/**
 * Reads `script.md`: the words that are spoken, and the markers on them.
 * A marker is a tag right after its word: `Brazil{#brazil}` names a moment;
 * `Brazil{focus=BR}` or `Brazil{#brazil focus=BR}` also gives params that
 * follow cues their value there (ADR 0024). A tag without an id is named
 * `cue-1`, `cue-2`… in order.
 * Headings, `[stage directions]` and HTML comments are not spoken; a link's text is.
 */
export const parseScript = (markdown: string, file?: string): ParsedScript => {
  const words: ScriptWord[] = [];
  const markers: ScriptMarker[] = [];
  const diagnostics: Diagnostic[] = [];
  const seen = new Set<string>();
  let unnamed = 0;

  const lines = markdown
    .replace(/<!--[\s\S]*?-->/g, (c) => c.replace(/[^\n]/g, " "))
    .split("\n");
  lines.forEach((raw, lineIndex) => {
    const line = lineIndex + 1;
    if (/^\s{0,3}#{1,6}\s/.test(raw)) return;
    for (const match of raw.matchAll(TOKEN)) {
      const [token, tagBody] = match;
      if (tagBody !== undefined) {
        const tag = readTag(tagBody);
        if (tag.bad.length || (!tag.id && !tag.cue)) {
          diagnostics.push({
            severity: "error",
            file,
            path: `line ${line}`,
            message: `Cannot read the marker {${tagBody}}: write {#id}, {name=value} or both, e.g. {#brazil focus=BR}.`,
          });
          continue;
        }
        const markerId = tag.id ?? `cue-${++unnamed}`;
        if (seen.has(markerId)) {
          diagnostics.push({
            severity: "error",
            file,
            path: `line ${line}`,
            message: `Marker "${markerId}" is used twice; marker ids are unique.`,
          });
          continue;
        }
        seen.add(markerId);
        if (words.length === 0) {
          diagnostics.push({
            severity: "error",
            file,
            path: `line ${line}`,
            message: `Marker "${markerId}" has no word before it.`,
          });
          continue;
        }
        markers.push({
          id: markerId,
          wordIndex: words.length - 1,
          line,
          ...(tag.cue ? { cue: tag.cue } : {}),
        });
        continue;
      }
      if (token.startsWith("[")) {
        const link = /^\[([^\]]*)\]\(/.exec(token);
        if (!link?.[1]) continue;
        for (const w of link[1].matchAll(
          /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu,
        )) {
          words.push({ text: w[0], norm: normalizeWord(w[0]), line });
        }
        continue;
      }
      if (token.startsWith("<!--")) continue;
      words.push({ text: token, norm: normalizeWord(token), line });
    }
  });
  return { words, markers, diagnostics };
};

const editDistance = (a: string, b: string): number => {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        (row[j] as number) + 1,
        (next[j - 1] as number) + 1,
        (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length] as number;
};

/** Close enough to be the same word heard wrong; a different word ("Chile" for "Brazil") is not. */
const similar = (a: string, b: string): boolean =>
  editDistance(a, b) <=
  Math.max(1, Math.floor(Math.max(a.length, b.length) / 3));

/** For each script word, the index of the spoken word it matches, by longest common subsequence. */
export const alignWords = (
  script: readonly string[],
  spoken: readonly string[],
): (number | undefined)[] => {
  const n = script.length;
  const m = spoken.length;
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const row = table[i] as Uint32Array;
      const next = table[i + 1] as Uint32Array;
      row[j] =
        script[i] === spoken[j]
          ? (next[j + 1] as number) + 1
          : Math.max(next[j] as number, row[j + 1] as number);
    }
  }
  const result: (number | undefined)[] = new Array(n).fill(undefined);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (script[i] === spoken[j]) {
      result[i] = j;
      i++;
      j++;
    } else if (
      ((table[i + 1] as Uint32Array)[j] as number) >=
      ((table[i] as Uint32Array)[j + 1] as number)
    ) {
      i++;
    } else {
      j++;
    }
  }

  // A word heard slightly wrong ("them" as "then") between two matches, with equal gaps on both sides, is matched by position.
  let prevS = -1;
  let prevT = -1;
  for (let k = 0; k <= n; k++) {
    const t = k < n ? result[k] : m;
    if (t === undefined) continue;
    const gapS = k - prevS - 1;
    const gapT = t - prevT - 1;
    if (gapS > 0 && gapS === gapT) {
      for (let g = 1; g <= gapS; g++) {
        if (similar(script[prevS + g] as string, spoken[prevT + g] as string)) {
          result[prevS + g] = prevT + g;
        }
      }
    }
    prevS = k;
    prevT = t;
  }
  return result;
};

export type ResolvedScriptMarkers = {
  times: Record<string, number>;
  diagnostics: Diagnostic[];
};

/**
 * Gives each script marker the time its word was spoken. A marker whose word
 * is not in what was spoken keeps its `previous` time if there is one, and is
 * reported either way: it never jumps to 0.
 */
export const resolveScriptMarkers = (
  script: ParsedScript,
  spoken: readonly TimedWord[] | undefined,
  previous: Record<string, number> = {},
  file?: string,
): ResolvedScriptMarkers => {
  const times: Record<string, number> = {};
  const diagnostics: Diagnostic[] = [];
  if (script.markers.length === 0) return { times, diagnostics };

  if (!spoken || spoken.length === 0) {
    for (const marker of script.markers) {
      const kept = previous[marker.id];
      if (kept !== undefined) times[marker.id] = kept;
    }
    diagnostics.push({
      severity: "info",
      file,
      message: `The script is not voiced yet, so its markers (${script.markers.map((m) => m.id).join(", ")}) have no time.`,
    });
    return { times, diagnostics };
  }

  const alignment = alignWords(
    script.words.map((w) => w.norm),
    spoken.map((w) => normalizeWord(w.text)),
  );
  for (const marker of script.markers) {
    const index = alignment[marker.wordIndex];
    const word = script.words[marker.wordIndex];
    if (index !== undefined) {
      times[marker.id] = (spoken[index] as TimedWord).start;
      continue;
    }
    const kept = previous[marker.id];
    if (kept !== undefined) times[marker.id] = kept;
    diagnostics.push({
      severity: "warning",
      file,
      path: `line ${marker.line}`,
      message: `Marker "${marker.id}" lost its word: "${word?.text}" is not in the narration.${kept !== undefined ? ` It keeps its last time, ${kept}s.` : ""} Voice the script again, or move the marker.`,
    });
  }
  return { times, diagnostics };
};
