import type { Diagnostic } from "./diagnostics";
import type { Clip, Cue, Time, Timeline } from "./schema";

export type ClipSpan = { start: number; end: number };

/** A marker with a cue, placed in time. */
export type PlacedCue = { id: string; time: number; cue: Cue };

export type ResolvedTimeline = {
  /** Every clip by id; undefined when its start cannot be resolved (it is then not drawn). */
  clips: Map<string, ClipSpan | undefined>;
  /** Every marker with a time: the timeline's own and the script's. */
  markers: Record<string, number>;
  /** Every marker that carries a cue and has a time, in time order. */
  cues: PlacedCue[];
  diagnostics: Diagnostic[];
  /** Resolves any Time against this timeline; undefined (never 0) when it cannot. */
  time(time: Time): number | undefined;
};

type Located = { clip: Clip; path: string };

/**
 * Works out when everything happens. Anchors may point at markers or at other
 * clips; unknown names and cycles are reported, and what depends on them stays
 * unresolved rather than falling back to 0.
 */
export const resolveTimeline = (
  timeline: Timeline,
  externalMarkers: Record<string, number> = {},
  file?: string,
  externalCues: Record<string, Cue> = {},
): ResolvedTimeline => {
  const diagnostics: Diagnostic[] = [];
  const report = (path: string | undefined, message: string) =>
    diagnostics.push({ severity: "error", file, path, message });

  const clipsById = new Map<string, Located>();
  timeline.tracks.forEach((track, ti) => {
    track.clips.forEach((clip, ci) => {
      const path = `tracks[${ti}].clips[${ci}]`;
      if (clipsById.has(clip.id)) {
        report(
          `${path}.id`,
          `Clip id "${clip.id}" is used twice; clip ids are unique in a timeline.`,
        );
        return;
      }
      clipsById.set(clip.id, { clip, path });
    });
  });

  const markerDefs = new Map<string, { at: Time; path: string }>();
  (timeline.markers ?? []).forEach((marker, i) => {
    const path = `markers[${i}]`;
    if (markerDefs.has(marker.id) || marker.id in externalMarkers) {
      report(
        `${path}.id`,
        `Marker "${marker.id}" is defined twice (markers in the timeline and the script share one set of ids).`,
      );
      return;
    }
    markerDefs.set(marker.id, { at: marker.at, path });
  });

  const done = new Map<string, number | undefined>();
  const visiting: string[] = [];
  const reported = new Set<string>();

  const resolveNode = (
    node: string,
    at: Time,
    path: string,
  ): number | undefined => {
    if (done.has(node)) return done.get(node);
    if (visiting.includes(node)) {
      const cycle = [...visiting.slice(visiting.indexOf(node)), node].join(
        " → ",
      );
      if (!reported.has(cycle)) {
        reported.add(cycle);
        report(path, `These times depend on each other in a circle: ${cycle}.`);
      }
      return undefined;
    }
    visiting.push(node);
    const value = resolveTime(at, path);
    visiting.pop();
    done.set(node, value);
    return value;
  };

  const resolveTime = (time: Time, path: string): number | undefined => {
    if (typeof time === "number") return time;
    const offset = time.offset ?? 0;
    const [kind, rest] = time.at.split(":") as [string, string];
    if (kind === "marker") {
      if (rest in externalMarkers)
        return (externalMarkers[rest] as number) + offset;
      const def = markerDefs.get(rest);
      if (!def) {
        const known = [...markerDefs.keys(), ...Object.keys(externalMarkers)];
        report(
          path,
          `There is no marker "${rest}".${known.length ? ` Markers: ${known.join(", ")}.` : ""}`,
        );
        return undefined;
      }
      const base = resolveNode(`marker:${rest}`, def.at, def.path);
      return base === undefined ? undefined : base + offset;
    }
    const [clipId, edge] = rest.split(".") as [string, "start" | "end"];
    const target = clipsById.get(clipId);
    if (!target) {
      report(path, `There is no clip "${clipId}".`);
      return undefined;
    }
    const start = resolveNode(
      `clip:${clipId}`,
      target.clip.start,
      `${target.path}.start`,
    );
    if (start === undefined) return undefined;
    return (edge === "end" ? start + target.clip.duration : start) + offset;
  };

  const clips = new Map<string, ClipSpan | undefined>();
  for (const [id, { clip, path }] of clipsById) {
    const start = resolveNode(`clip:${id}`, clip.start, `${path}.start`);
    clips.set(
      id,
      start === undefined ? undefined : { start, end: start + clip.duration },
    );
  }

  const markers: Record<string, number> = { ...externalMarkers };
  for (const [id, def] of markerDefs) {
    const value = resolveNode(`marker:${id}`, def.at, def.path);
    if (value !== undefined) markers[id] = value;
  }

  const time = (t: Time): number | undefined => {
    if (typeof t === "number") return t;
    const offset = t.offset ?? 0;
    const [kind, rest] = t.at.split(":") as [string, string];
    if (kind === "marker") {
      const m = markers[rest];
      return m === undefined ? undefined : m + offset;
    }
    const [clipId, edge] = rest.split(".") as [string, string];
    const span = clips.get(clipId);
    if (!span) return undefined;
    return (edge === "end" ? span.end : span.start) + offset;
  };

  const cues: PlacedCue[] = [];
  const cueOf = new Map<string, Cue>(Object.entries(externalCues));
  for (const marker of timeline.markers ?? [])
    if (marker.cue) cueOf.set(marker.id, marker.cue);
  for (const [id, cue] of cueOf) {
    const at = markers[id];
    if (at !== undefined) cues.push({ id, time: at, cue });
  }
  cues.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));

  return { clips, markers, cues, diagnostics, time };
};

/** When the timeline ends: the end of its last placed clip. */
export const timelineDuration = (resolved: ResolvedTimeline): number => {
  let end = 0;
  for (const span of resolved.clips.values())
    if (span && span.end > end) end = span.end;
  return end;
};
