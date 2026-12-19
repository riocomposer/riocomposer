import { beatTriggers, type Composition, compositionTime } from "./composition";
import type { Diagnostic } from "./diagnostics";
import { ease, interpolateValue } from "./interpolate";
import {
  type PlacedCue,
  type ResolvedTimeline,
  resolveTimeline,
} from "./resolve";
import {
  BIND_SOURCES,
  type Binding,
  type Clip,
  type Cue,
  type Follow,
  isBinding,
  isFollow,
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
  /** For each param that follows cues: the move it is making, for modules that draw the move themselves. */
  cues?: Record<string, CueState>;
  /** Shader passes on this layer's picture, with their params at this moment. */
  effects: { module: string; params: Record<string, unknown> }[];
  /** While this clip arrives: blend from `from` (the previous clip on its track) with this module. */
  transition?: {
    module: string;
    progress: number;
    params: Record<string, unknown>;
    from: Layer;
  };
  /** When the clip places a composition: its layers at the time inside it, drawn as this one layer's picture. */
  children?: Layer[];
};

/**
 * Where a param that follows cues is: moving from one cue's value to the
 * next. `progress` is eased, 0 at the start of the move and 1 once it has
 * arrived. Before the first cue, `from` and `to` are both the initial value.
 */
export type CueState = {
  from: unknown;
  to: unknown;
  progress: number;
  /** The marker whose cue `to` came from. */
  cue?: string;
};

export type EvaluateContext = {
  fps: number;
  /** Markers from outside the timeline (the script's). */
  markers?: Record<string, number>;
  /** Cues of markers from outside the timeline (the script's), by marker id. */
  cues?: Record<string, Cue>;
  /** Pass a resolution to reuse it across frames. */
  resolved?: ResolvedTimeline;
  file?: string;
  /** Compositions clips may place, by module id (ADR 0033). */
  compositions?: Record<string, Composition>;
  /** The compositions this timeline is inside, outermost first: placing one of them again is a cycle. */
  within?: string[];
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

const DEFAULT_TRANSITION = 0.8;

/** Where a param that follows cues is at absolute time `time`. */
export const followState = (
  name: string,
  follow: Follow,
  cues: readonly PlacedCue[],
  time: number,
): CueState => {
  const steps = cues.filter((c) => name in c.cue);
  const transition = follow.transition ?? DEFAULT_TRANSITION;
  const lead = follow.lead ?? transition;
  let from: unknown = follow.initial;
  let state: CueState = { from, to: from, progress: 1 };
  for (const step of steps) {
    const begins = step.time - lead;
    if (time < begins) break;
    const to = step.cue[name];
    const raw = transition <= 0 ? 1 : Math.min(1, (time - begins) / transition);
    state = {
      from,
      to,
      progress: ease(follow.ease ?? "inOut", raw),
      cue: step.id,
    };
    from = to;
  }
  return state;
};

/** Every param's value at a clip-local time. */
export const evaluateParams = (
  values: Record<string, unknown> | undefined,
  local: number,
  span: { start: number; duration: number },
  resolved: ResolvedTimeline,
  report: (path: string, diagnostic: Omit<Diagnostic, "path">) => void,
  path: string,
  time = span.start + local,
  cueStates?: Record<string, CueState>,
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
    } else if (isFollow(value)) {
      const state = followState(name, value, resolved.cues, time);
      if (cueStates) cueStates[name] = state;
      params[name] =
        state.from === undefined
          ? state.to
          : interpolateValue(state.from, state.to, state.progress);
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

/** The layers of a composition placed by `clip`, `local` seconds into the clip. */
const placeComposition = (
  clip: Clip,
  clipStart: number,
  local: number,
  path: string,
  env: {
    composition: Composition;
    resolved: ResolvedTimeline;
    ctx: EvaluateContext;
    report: (path: string, diagnostic: Omit<Diagnostic, "path">) => void;
    diagnostics: Diagnostic[];
  },
): Layer[] | undefined => {
  const { composition, ctx, report } = env;
  const within = ctx.within ?? [];
  if (within.includes(clip.module)) {
    report(`${path}.module`, {
      severity: "error",
      message: `Composition "${clip.module}" places itself (${[...within, clip.module].join(" → ")}), so it is not drawn here.`,
    });
    return undefined;
  }
  const { triggers, unresolved } = beatTriggers(clip, clipStart, env.resolved);
  for (const id of unresolved)
    report(`${path}.beats.${id}`, {
      severity: "error",
      message: `This beat's time cannot be resolved (${JSON.stringify(clip.beats?.[id])}), so the composition plays through it.`,
    });
  const lastFrame = Math.max(0, composition.duration - 1 / ctx.fps);
  const inner = compositionTime(
    local,
    composition.beats,
    triggers,
    lastFrame,
    1 / ctx.fps,
  );
  const frame = evaluate(composition.timeline, inner, {
    fps: ctx.fps,
    resolved: composition.resolved,
    compositions: ctx.compositions,
    within: [...within, clip.module],
    file: composition.file,
  });
  env.diagnostics.push(
    ...frame.diagnostics.slice(composition.resolved.diagnostics.length),
  );
  const prefix = (layer: Layer): Layer => ({
    ...layer,
    clipId: `${clip.id}/${layer.clipId}`,
    ...(layer.transition
      ? {
          transition: {
            ...layer.transition,
            from: prefix(layer.transition.from),
          },
        }
      : {}),
  });
  return frame.layers.map(prefix);
};

/**
 * The frame that time `t` falls in. Frame n lasts from n / fps up to the next
 * one, so this floors; the tolerance keeps a frame's own start time (209 / 30,
 * which multiplies back to 208.999…) in that frame.
 */
export const frameAt = (t: number, fps: number): number =>
  Math.floor(t * fps + 1e-6);

/** The frame at time `t`: which clips are showing, every parameter's value, and each layer's effects and transition. */
export const evaluate = (
  timeline: Timeline,
  t: number,
  ctx: EvaluateContext,
): Frame => {
  const resolved =
    ctx.resolved ?? resolveTimeline(timeline, ctx.markers, ctx.file, ctx.cues);
  const frame = frameAt(t, ctx.fps);
  const time = frame / ctx.fps;
  const diagnostics: Diagnostic[] = [...resolved.diagnostics];
  const report = (path: string, d: Omit<Diagnostic, "path">) =>
    diagnostics.push({ ...d, file: ctx.file, path });
  const layers: Layer[] = [];
  const lastFrame = 1 / ctx.fps;

  timeline.tracks.forEach((track, trackIndex) => {
    if (track.hidden) return;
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
      const cueStates: Record<string, CueState> = {};
      const layer: Layer = {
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
          cueStates,
        ),
        ...(Object.keys(cueStates).length ? { cues: cueStates } : {}),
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
      const composition = ctx.compositions?.[clip.module];
      if (composition)
        layer.children = placeComposition(clip, span.start, local, path, {
          composition,
          resolved,
          ctx,
          report,
          diagnostics,
        });
      return layer;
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
