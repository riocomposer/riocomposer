import {
  evaluate,
  formatDiagnostic,
  type Time,
  timelineDuration,
} from "@riocomposer/timeline";
import { checkProject } from "./check";
import type { LoadedProject } from "./workspace";

const secs = (n: number | undefined) =>
  n === undefined ? "unplaced" : `${Number(n.toFixed(3))}s`;

const timeText = (t: Time) =>
  typeof t === "number"
    ? `${t}s`
    : `${t.at}${t.offset ? ` ${t.offset > 0 ? "+" : ""}${t.offset}s` : ""}`;

const short = (value: unknown) => {
  const text = JSON.stringify(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

/** The project as text, for people and agents: tracks, clips with resolved times, markers, problems. */
export const formatTimeline = (project: LoadedProject, at?: number): string => {
  const diagnostics = checkProject(project);
  const { file, timeline, resolved } = project;
  const lines: string[] = [];
  if (!file || !timeline || !resolved) {
    return [
      `${project.name}: cannot be read`,
      ...diagnostics.map(formatDiagnostic),
    ].join("\n");
  }
  lines.push(
    `${file.name} — ${file.width}×${file.height} @ ${file.fps} fps, ${secs(timelineDuration(resolved))}`,
  );

  const markers = Object.entries(resolved.markers).sort((a, b) => a[1] - b[1]);
  const scriptOnly =
    project.script?.markers.filter((m) => !(m.id in resolved.markers)) ?? [];
  if (markers.length || scriptOnly.length) {
    lines.push("", "markers");
    const cueOf = new Map(resolved.cues.map((c) => [c.id, c.cue]));
    for (const [id, time] of markers) {
      const cue = cueOf.get(id);
      lines.push(
        `  ${id.padEnd(16)} ${secs(time)}${id in project.scriptMarkers ? `  (script: "${project.script?.words[project.script.markers.find((m) => m.id === id)?.wordIndex ?? -1]?.text}")` : ""}${cue ? `  cue ${JSON.stringify(cue)}` : ""}`,
      );
    }
    for (const m of scriptOnly)
      lines.push(
        `  ${m.id.padEnd(16)} unplaced  (script: "${project.script?.words[m.wordIndex]?.text}")`,
      );
  }

  if (at === undefined) {
    timeline.tracks.forEach((track, i) => {
      lines.push("", `track ${i} "${track.id}"${i === 0 ? " (back)" : ""}`);
      for (const clip of track.clips) {
        const span = resolved.clips.get(clip.id);
        const anchored =
          typeof clip.start === "number"
            ? ""
            : `  start = ${timeText(clip.start)}`;
        lines.push(
          `  ${clip.id.padEnd(16)} ${clip.module.padEnd(12)} ${secs(span?.start)} → ${secs(span?.end)}${anchored}`,
        );
      }
    });
  } else {
    const frame = evaluate(timeline, at, {
      fps: file.fps,
      resolved,
      file: project.timelinePath,
    });
    lines.push(
      "",
      `at ${secs(frame.time)} (frame ${frame.frame}), back to front`,
    );
    if (frame.layers.length === 0) lines.push("  nothing on screen");
    for (const layer of frame.layers) {
      lines.push(
        `  ${layer.clipId} (${layer.module}, ${Math.round(layer.progress * 100)}%)`,
      );
      for (const [name, value] of Object.entries(layer.params)) {
        const move = layer.cues?.[name];
        const moving =
          move && move.progress < 1
            ? `  (moving ${short(move.from)} → ${short(move.to)}, ${Math.round(move.progress * 100)}%, cue ${move.cue})`
            : move?.cue
              ? `  (cue ${move.cue})`
              : "";
        lines.push(`    ${name} = ${short(value)}${moving}`);
      }
    }
  }

  if (diagnostics.length)
    lines.push(
      "",
      "problems",
      ...diagnostics.map((d) => `  ${formatDiagnostic(d)}`),
    );
  return lines.join("\n");
};
