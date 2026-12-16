import type { Diagnostic } from "./diagnostics";
import { type ResolvedTimeline, resolveTimeline } from "./resolve";
import type { Cue, Timeline } from "./schema";

/** Everything wrong with a timeline that its schema cannot see: names, references, circles, overlaps. */
export const validateTimeline = (
  timeline: Timeline,
  externalMarkers: Record<string, number> = {},
  file?: string,
  externalCues: Record<string, Cue> = {},
): { resolved: ResolvedTimeline; diagnostics: Diagnostic[] } => {
  const resolved = resolveTimeline(
    timeline,
    externalMarkers,
    file,
    externalCues,
  );
  const diagnostics = [...resolved.diagnostics];
  const trackIds = new Set<string>();
  timeline.tracks.forEach((track, ti) => {
    if (trackIds.has(track.id)) {
      diagnostics.push({
        severity: "error",
        file,
        path: `tracks[${ti}].id`,
        message: `Track id "${track.id}" is used twice.`,
      });
    }
    trackIds.add(track.id);
    const spans = track.clips
      .map((clip) => ({ clip, span: resolved.clips.get(clip.id) }))
      .filter(
        (x): x is { clip: typeof x.clip; span: NonNullable<typeof x.span> } =>
          x.span !== undefined,
      )
      .sort((a, b) => a.span.start - b.span.start);
    for (let i = 1; i < spans.length; i++) {
      const prev = spans[i - 1] as (typeof spans)[number];
      const cur = spans[i] as (typeof spans)[number];
      if (cur.span.start < prev.span.end - 1e-9) {
        diagnostics.push({
          severity: "warning",
          file,
          path: `tracks[${ti}]`,
          message: `Clips "${prev.clip.id}" and "${cur.clip.id}" overlap on track "${track.id}"; put one on another track to layer them.`,
        });
      }
    }
  });
  return { resolved, diagnostics };
};
