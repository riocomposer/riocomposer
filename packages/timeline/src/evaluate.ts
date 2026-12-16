import type { Diagnostic } from "./diagnostics";
import { ease, interpolateValue } from "./interpolate";
import { type ResolvedTimeline, resolveTimeline } from "./resolve";
import {
  BIND_SOURCES,
  type Binding,
  type Clip,
  isBinding,
  isKeyframes,
  type Keyframe,
  type Timeline,
} from "./schema";

/** One clip as it is at a moment: what a compositor draws. */
export type Layer = {
  clipId: string;
  trackId: string;
  /** Draw order: 0 is at the back. */
  trackIndex: number;
  module: string;
  /** Seconds since the clip started. */
  localTime: number;
  /** 0 at the clip's start, 1 at its end. */
  progress: number;
  duration: number;
  params: Record<string, unknown>;
};

export type EvaluateContext = {
  fps: number;
  /** Markers from outside the timeline (the script's). */
  markers?: Record<string, number>;
  /** Pass a resolution to reuse it across frames. */
  resolved?: ResolvedTimeline;
  file?: string;
};

export type Frame = {
  /** The time asked for, snapped to the frame it falls in. */
  time: number;
  frame: number;
  layers: Layer[];
  diagnostics: Diagnostic[];
};

const bindingValue = (
  binding: Binding,
  sources: Record<(typeof BIND_SOURCES)[number], number>,
): number | undefined => {
  if (!(binding.bind in sources)) return undefined;
  const raw = sources[binding.bind as keyof typeof sources];
  const from = binding.map?.from ?? [0, 1];
  const to = binding.map?.to;
  if (!to) return raw;
  const p = from[1] === from[0] ? 0 : (raw - from[0]) / (from[1] - from[0]);
  return to[0] + (to[1] - to[0]) * p;
};

const keyframeValue = (
  keyframes: { t: number; k: Keyframe }[],
  local: number,
): unknown => {
  const first = keyframes[0];
  if (!first) return undefined;
  if (local <= first.t) return first.k.value;
  for (let i = 1; i < keyframes.length; i++) {
    const next = keyframes[i] as { t: number; k: Keyframe };
    if (local < next.t) {
      const prev = keyframes[i - 1] as { t: number; k: Keyframe };
      const p = (local - prev.t) / (next.t - prev.t);
      return interpolateValue(prev.k.value, next.k.value, ease(next.k.ease, p));
    }
  }
  return (keyframes[keyframes.length - 1] as { k: Keyframe }).k.value;
};

/** The frame at time `t`: which clips are showing and every parameter's value. */
export const evaluate = (
  timeline: Timeline,
  t: number,
  ctx: EvaluateContext,
): Frame => {
  const resolved =
    ctx.resolved ?? resolveTimeline(timeline, ctx.markers, ctx.file);
  const frame = Math.round(t * ctx.fps);
  const time = frame / ctx.fps;
  const diagnostics: Diagnostic[] = [...resolved.diagnostics];
  const layers: Layer[] = [];

  timeline.tracks.forEach((track, trackIndex) => {
    track.clips.forEach((clip: Clip, clipIndex) => {
      const span = resolved.clips.get(clip.id);
      if (!span || time < span.start || time >= span.end) return;
      const localTime = time - span.start;
      const progress = localTime / clip.duration;
      const sources = {
        time,
        "clip.time": localTime,
        "clip.progress": progress,
      };
      const params: Record<string, unknown> = {};
      for (const [name, value] of Object.entries(clip.params ?? {})) {
        const path = `tracks[${trackIndex}].clips[${clipIndex}].params.${name}`;
        if (isKeyframes(value)) {
          const placed: { t: number; k: Keyframe }[] = [];
          value.keyframes.forEach((k, i) => {
            const at = typeof k.t === "number" ? k.t : resolved.time(k.t);
            if (at === undefined) {
              diagnostics.push({
                severity: "error",
                file: ctx.file,
                path: `${path}.keyframes[${i}].t`,
                message: `This keyframe's time cannot be resolved (${JSON.stringify(k.t)}), so it is ignored.`,
              });
              return;
            }
            placed.push({
              t: typeof k.t === "number" ? at : at - span.start,
              k,
            });
          });
          placed.sort((a, b) => a.t - b.t);
          params[name] = keyframeValue(placed, localTime);
        } else if (isBinding(value)) {
          const bound = bindingValue(value, sources);
          if (bound === undefined) {
            diagnostics.push({
              severity: "warning",
              file: ctx.file,
              path,
              message: `"${value.bind}" is not a source Rio has yet (${BIND_SOURCES.join(", ")}).`,
            });
          }
          params[name] = bound;
        } else {
          params[name] = value;
        }
      }
      layers.push({
        clipId: clip.id,
        trackId: track.id,
        trackIndex,
        module: clip.module,
        localTime,
        progress,
        duration: clip.duration,
        params,
      });
    });
  });
  return { time, frame, layers, diagnostics };
};
