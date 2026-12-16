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
  /** Shader passes on this layer's picture, with their params at this moment. */
  effects: { module: string; params: Record<string, unknown> }[];
  /** While this clip arrives: blend from `from` (the previous clip on its track) with this module. */
  transition?: {
    module: string;
    progress: number;
    params: Record<string, unknown>;
    from: Layer;
  };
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

type ParamValues = Record<string, unknown>;

/** Every param's value at a clip-local time. */
export const evaluateParams = (
  values: Record<string, unknown> | undefined,
  local: number,
  span: { start: number; duration: number },
  resolved: ResolvedTimeline,
  report: (path: string, diagnostic: Omit<Diagnostic, "path">) => void,
  path: string,
  time = span.start + local,
): ParamValues => {
  const sources = {
    time,
    "clip.time": local,
    "clip.progress": local / span.duration,
  };
  const params: ParamValues = {};
  for (const [name, value] of Object.entries(values ?? {})) {
    const at = `${path}.${name}`;
    if (isKeyframes(value)) {
      const placed: { t: number; k: Keyframe }[] = [];
      value.keyframes.forEach((k, i) => {
        const abs = typeof k.t === "number" ? k.t : resolved.time(k.t);
        if (abs === undefined) {
          report(`${at}.keyframes[${i}].t`, {
            severity: "error",
            message: `This keyframe's time cannot be resolved (${JSON.stringify(k.t)}), so it is ignored.`,
          });
          return;
        }
        placed.push({ t: typeof k.t === "number" ? abs : abs - span.start, k });
      });
      placed.sort((a, b) => a.t - b.t);
      params[name] = keyframeValue(placed, local);
    } else if (isBinding(value)) {
      const bound = bindingValue(value, sources);
      if (bound === undefined) {
        report(at, {
          severity: "warning",
          message: `"${value.bind}" is not a source Rio has yet (${BIND_SOURCES.join(", ")}).`,
        });
      }
      params[name] = bound;
    } else {
      params[name] = value;
    }
  }
  return params;
};

/** The frame at time `t`: which clips are showing, every parameter's value, and each layer's effects and transition. */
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
  const report = (path: string, d: Omit<Diagnostic, "path">) =>
    diagnostics.push({ ...d, file: ctx.file, path });
  const layers: Layer[] = [];
  const lastFrame = 1 / ctx.fps;

  timeline.tracks.forEach((track, trackIndex) => {
    const placed = track.clips
      .map((clip, clipIndex) => ({
        clip,
        clipIndex,
        span: resolved.clips.get(clip.id),
      }))
      .filter(
        (
          c,
        ): c is {
          clip: Clip;
          clipIndex: number;
          span: NonNullable<typeof c.span>;
        } => c.span !== undefined,
      )
      .sort((a, b) => a.span.start - b.span.start);

    const layerOf = (entry: (typeof placed)[number], local: number): Layer => {
      const { clip, clipIndex, span } = entry;
      const path = `tracks[${trackIndex}].clips[${clipIndex}]`;
      const at = { start: span.start, duration: clip.duration };
      return {
        clipId: clip.id,
        trackId: track.id,
        trackIndex,
        module: clip.module,
        localTime: local,
        progress: local / clip.duration,
        duration: clip.duration,
        params: evaluateParams(
          clip.params,
          local,
          at,
          resolved,
          report,
          `${path}.params`,
          span.start + local,
        ),
        effects: (clip.effects ?? []).map((effect, i) => ({
          module: effect.module,
          params: evaluateParams(
            effect.params,
            local,
            at,
            resolved,
            report,
            `${path}.effects[${i}].params`,
            span.start + local,
          ),
        })),
      };
    };

    const hidden = new Set<string>();
    const shown: Layer[] = [];
    placed.forEach((entry, i) => {
      const { clip, span } = entry;
      if (time < span.start || time >= span.end) return;
      const layer = layerOf(entry, time - span.start);
      const transition = clip.transition;
      const previous = placed[i - 1];
      if (transition && previous && layer.localTime < transition.duration) {
        const fromLocal = Math.min(
          time - previous.span.start,
          previous.clip.duration - lastFrame,
        );
        layer.transition = {
          module: transition.module,
          progress: layer.localTime / transition.duration,
          params: evaluateParams(
            transition.params,
            layer.localTime,
            { start: span.start, duration: transition.duration },
            resolved,
            report,
            `tracks[${trackIndex}].clips[${entry.clipIndex}].transition.params`,
          ),
          from: layerOf(previous, Math.max(0, fromLocal)),
        };
        hidden.add(previous.clip.id);
      }
      shown.push(layer);
    });
    layers.push(...shown.filter((l) => !hidden.has(l.clipId)));
  });
  return { time, frame, layers, diagnostics };
};
