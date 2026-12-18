import {
  type Clip,
  type ClipSpan,
  type Ease,
  isBinding,
  isFollow,
  isKeyframes,
  type Keyframe,
  type Keyframes,
  type Time,
  type Track,
} from "@riocomposer/timeline";
import { snapTo } from "./timelineDrag";

/** Resolves a time (seconds or an anchor) to seconds on the timeline. */
export type Resolve = (t: Time) => number | undefined;

/** A keyframe on the timeline: `index` is its place in the param's `keyframes`, `time` absolute. */
export type PlacedKey = {
  clipId: string;
  param: string;
  index: number;
  time: number;
  ease?: Ease;
};

/** A stretch where a param moves without keyframes: a binding or cues. */
export type DrivenSpan = {
  clipId: string;
  start: number;
  end: number;
  label: string;
};

export type ParamRow = {
  param: string;
  keys: PlacedKey[];
  driven: DrivenSpan[];
};

/** A keyframe's absolute time: numeric `t` counts from the clip's start, an anchor is absolute. */
const keyTime = (k: Keyframe, span: ClipSpan, resolve: Resolve) =>
  typeof k.t === "number" ? span.start + k.t : resolve(k.t);

const keyframesOf = (clip: Clip, param: string): Keyframes | undefined => {
  const value = clip.params?.[param];
  return isKeyframes(value) ? value : undefined;
};

/** One row per animated param across a track's clips, in the order the params first appear. */
export const trackRows = (
  track: Track,
  spans: Record<string, ClipSpan | null | undefined>,
  resolve: Resolve,
): ParamRow[] => {
  const rows = new Map<string, ParamRow>();
  const row = (param: string) => {
    let r = rows.get(param);
    if (!r) {
      r = { param, keys: [], driven: [] };
      rows.set(param, r);
    }
    return r;
  };
  for (const clip of track.clips) {
    const span = spans[clip.id];
    if (!span) continue;
    for (const [param, value] of Object.entries(clip.params ?? {})) {
      if (isKeyframes(value)) {
        const r = row(param);
        value.keyframes.forEach((k, index) => {
          const time = keyTime(k, span, resolve);
          if (time !== undefined)
            r.keys.push({ clipId: clip.id, param, index, time, ease: k.ease });
        });
      } else if (isBinding(value) || isFollow(value)) {
        row(param).driven.push({
          clipId: clip.id,
          start: span.start,
          end: span.end,
          label: isBinding(value) ? `bind ${value.bind}` : "follow cues",
        });
      }
    }
  }
  for (const r of rows.values()) r.keys.sort((x, y) => x.time - y.time);
  return [...rows.values()];
};

/** Every moment one of the clip's params has a keyframe, once each, in order. */
export const clipKeyTimes = (
  clip: Clip,
  span: ClipSpan,
  resolve: Resolve,
): number[] => {
  const times = new Set<number>();
  for (const value of Object.values(clip.params ?? {}))
    if (isKeyframes(value))
      for (const k of value.keyframes) {
        const t = keyTime(k, span, resolve);
        if (t !== undefined) times.add(Number(t.toFixed(6)));
      }
  return [...times].sort((x, y) => x - y);
};

const sorted = (
  keyframes: Keyframe[],
  span: ClipSpan,
  resolve: Resolve,
): Keyframe[] =>
  keyframes
    .map((k) => ({
      k,
      t: keyTime(k, span, resolve) ?? Number.POSITIVE_INFINITY,
    }))
    .sort((x, y) => x.t - y.t)
    .map(({ k }) => k);

const round = (t: number) => Number(t.toFixed(4));

/**
 * Where a dragged keyframe lands: snapped to the candidates, then to a frame,
 * and kept inside its clip. An anchored keyframe keeps its anchor and only its
 * offset changes. `value` is the param's new keyframes, undefined if it did not move.
 */
export const moveKeyframe = (
  clip: Clip,
  span: ClipSpan,
  param: string,
  index: number,
  delta: number,
  candidates: number[],
  threshold: number,
  fps: number,
  resolve: Resolve,
): { time: number; value?: Keyframes } => {
  const current = keyframesOf(clip, param);
  const k = current?.keyframes[index];
  const from = k && keyTime(k, span, resolve);
  if (!current || !k || from === undefined) return { time: from ?? 0 };
  let time = snapTo(from + delta, candidates, threshold);
  time = Math.round(time * fps) / fps;
  time = Math.min(span.end, Math.max(span.start, time));
  const moved = round(time - from);
  if (moved === 0) return { time: from };
  let t: Time;
  if (typeof k.t === "number") t = round(time - span.start);
  else {
    const offset = round((k.t.offset ?? 0) + moved);
    t = offset ? { ...k.t, offset } : { at: k.t.at };
  }
  const keyframes = current.keyframes.map((each, i) =>
    i === index ? { ...each, t } : each,
  );
  return {
    time,
    value: { ...current, keyframes: sorted(keyframes, span, resolve) },
  };
};

/** The param without keyframe `index`; without its last one it keeps that value, unanimated. */
export const removeKeyframe = (
  clip: Clip,
  param: string,
  index: number,
): unknown => {
  const current = keyframesOf(clip, param);
  if (!current) return clip.params?.[param];
  if (current.keyframes.length <= 1) return current.keyframes[0]?.value;
  return {
    ...current,
    keyframes: current.keyframes.filter((_, i) => i !== index),
  };
};

/** Sets how the value arrives at keyframe `index`; linear, the default, is left out. */
export const setEase = (
  clip: Clip,
  param: string,
  index: number,
  ease: Ease,
): Keyframes => {
  const current = keyframesOf(clip, param) ?? { keyframes: [] };
  return {
    ...current,
    keyframes: current.keyframes.map((k, i) => {
      if (i !== index) return k;
      const { ease: _, ...rest } = k;
      return ease === "linear" ? rest : { ...rest, ease };
    }) as Keyframe[],
  };
};

/**
 * The ◆ button: removes the keyframe within half a frame of `time`, or adds
 * one there with `value` (animating a param that was a plain value).
 */
export const toggleKeyframe = (
  clip: Clip,
  span: ClipSpan,
  param: string,
  time: number,
  value: unknown,
  fps: number,
  resolve: Resolve,
): unknown => {
  const current = keyframesOf(clip, param);
  const local = round(
    Math.min(span.end, Math.max(span.start, time)) - span.start,
  );
  if (!current) return { keyframes: [{ t: local, value }] };
  const at = current.keyframes.findIndex((k) => {
    const t = keyTime(k, span, resolve);
    return t !== undefined && Math.abs(t - time) < 0.5 / fps;
  });
  if (at >= 0) return removeKeyframe(clip, param, at);
  return {
    ...current,
    keyframes: sorted(
      [...current.keyframes, { t: local, value } as Keyframe],
      span,
      resolve,
    ),
  };
};
