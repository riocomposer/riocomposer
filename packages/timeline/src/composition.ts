import { type ResolvedTimeline, resolveTimeline } from "./resolve";
import type { Clip, Timeline } from "./schema";

/** A beat of a composition: a marker with `beat: true`, at its time inside the composition. */
export type Beat = { id: string; at: number };

/** A composition another timeline can place: its timeline, resolved once. */
export type Composition = {
  timeline: Timeline;
  resolved: ResolvedTimeline;
  /** Seconds: the end of its last clip. */
  duration: number;
  beats: Beat[];
  file?: string;
};

/** When a placed composition is told to reach each beat, in seconds from the clip's start. */
export type BeatTriggers = Record<string, number | undefined>;

/** Resolves a composition's timeline on its own (it does not see the script's markers of the timeline placing it). */
export const compositionOf = (
  timeline: Timeline,
  file?: string,
): Composition => {
  const resolved = resolveTimeline(timeline, {}, file);
  let duration = 0;
  for (const span of resolved.clips.values())
    if (span && span.end > duration) duration = span.end;
  const beats: Beat[] = [];
  for (const marker of timeline.markers ?? []) {
    const at = resolved.markers[marker.id];
    if (marker.beat && at !== undefined) beats.push({ id: marker.id, at });
  }
  beats.sort((a, b) => a.at - b.at || a.id.localeCompare(b.id));
  return { timeline, resolved, duration, beats, file };
};

/**
 * The time inside a placed composition at `local` seconds into its clip. It
 * plays at normal speed; at a beat with a trigger it holds until the trigger,
 * then plays on from the beat. It holds on the frame before the beat (`frame`
 * seconds earlier), so what starts at the beat first shows at the trigger. A
 * trigger that comes before the beat is reached jumps to the beat. Beats
 * without a trigger are played through. The result never passes `end` (the
 * composition's last frame), so it holds there.
 */
export const compositionTime = (
  local: number,
  beats: readonly Beat[],
  triggers: BeatTriggers,
  end: number,
  frame = 0,
): number => {
  let inner = 0;
  let outer = 0;
  for (const beat of beats) {
    const trigger = triggers[beat.id];
    if (trigger === undefined || beat.at < inner) continue;
    if (local < trigger)
      return Math.min(
        end,
        Math.max(inner, beat.at - frame),
        inner + (local - outer),
      );
    inner = beat.at;
    outer = trigger;
  }
  return Math.min(end, inner + (local - outer));
};

/** Beats whose trigger comes before the composition reaches them: by how many seconds what leads up to each is cut. */
export const earlyBeats = (
  beats: readonly Beat[],
  triggers: BeatTriggers,
): { id: string; cut: number }[] => {
  const early: { id: string; cut: number }[] = [];
  let inner = 0;
  let outer = 0;
  for (const beat of beats) {
    const trigger = triggers[beat.id];
    if (trigger === undefined || beat.at < inner) continue;
    const reached = outer + (beat.at - inner);
    if (trigger < reached - 1e-6)
      early.push({ id: beat.id, cut: reached - trigger });
    inner = beat.at;
    outer = trigger;
  }
  return early;
};

/**
 * The triggers a clip gives, in seconds from its start. A number is already
 * that; an anchor is resolved in the placing timeline and made relative.
 */
export const beatTriggers = (
  clip: Clip,
  clipStart: number,
  resolved: ResolvedTimeline,
): { triggers: BeatTriggers; unresolved: string[] } => {
  const triggers: BeatTriggers = {};
  const unresolved: string[] = [];
  for (const [id, time] of Object.entries(clip.beats ?? {})) {
    if (typeof time === "number") {
      triggers[id] = time;
      continue;
    }
    const abs = resolved.time(time);
    if (abs === undefined) unresolved.push(id);
    else triggers[id] = abs - clipStart;
  }
  return { triggers, unresolved };
};

/**
 * How long a clip placing a composition should be by default: the
 * composition's length plus the time it would hold at its beats.
 */
export const placedDuration = (
  composition: Composition,
  triggers: BeatTriggers = {},
): number => {
  let inner = 0;
  let outer = 0;
  for (const beat of composition.beats) {
    const trigger = triggers[beat.id];
    if (trigger === undefined || beat.at < inner) continue;
    inner = beat.at;
    outer = trigger;
  }
  return Math.max(0, outer + (composition.duration - inner));
};
