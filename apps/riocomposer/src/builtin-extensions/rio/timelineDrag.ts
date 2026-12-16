import type { Clip, ClipSpan, Time } from "@riocomposer/timeline";

export type DragMode = "move" | "resize";

const snapToFrame = (t: number, fps: number) => Math.round(t * fps) / fps;

/** The candidate closest to `t` within `threshold`, else `t`. */
export const snapTo = (
  t: number,
  candidates: number[],
  threshold: number,
): number => {
  let best = t;
  let distance = threshold;
  for (const c of candidates) {
    const d = Math.abs(c - t);
    if (d <= distance) {
      best = c;
      distance = d;
    }
  }
  return best;
};

export type DragResult = {
  /** Where the clip would be, for drawing it while dragging. */
  span: ClipSpan;
  /** The `timeline.updateClip` changes, or undefined when nothing changed. */
  changes?: { start?: Time; duration?: number };
};

/**
 * Where a dragged clip lands. Moving snaps either edge to the candidates
 * (other clips' edges, markers, the playhead), then to a frame. A clip whose
 * start is an anchor keeps its anchor: only its offset changes.
 */
export const dragClip = (
  clip: Clip,
  span: ClipSpan,
  delta: number,
  mode: DragMode,
  candidates: number[],
  threshold: number,
  fps: number,
): DragResult => {
  const length = span.end - span.start;
  if (mode === "resize") {
    const end = snapToFrame(
      snapTo(span.end + delta, candidates, threshold),
      fps,
    );
    const duration = Math.max(1 / fps, Number((end - span.start).toFixed(6)));
    return {
      span: { start: span.start, end: span.start + duration },
      changes: duration === clip.duration ? undefined : { duration },
    };
  }
  let start = span.start + delta;
  const byStart = snapTo(start, candidates, threshold);
  const byEnd = snapTo(start + length, candidates, threshold) - length;
  const startSnapped = byStart !== start;
  const endSnapped = byEnd !== start;
  if (
    startSnapped &&
    (!endSnapped || Math.abs(byStart - start) <= Math.abs(byEnd - start))
  )
    start = byStart;
  else if (endSnapped) start = byEnd;
  start = Math.max(0, snapToFrame(start, fps));
  const moved = Number((start - span.start).toFixed(6));
  if (moved === 0) return { span };
  const next: Time =
    typeof clip.start === "number"
      ? Number(start.toFixed(6))
      : {
          ...clip.start,
          offset:
            Number(((clip.start.offset ?? 0) + moved).toFixed(6)) || undefined,
        };
  if (typeof next === "object" && next.offset === undefined) delete next.offset;
  return { span: { start, end: start + length }, changes: { start: next } };
};
