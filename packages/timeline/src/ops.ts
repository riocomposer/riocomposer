import { formatPath } from "./diagnostics";
import {
  type Clip,
  type Effect,
  type Marker,
  type Time,
  type Timeline,
  TimelineSchema,
  type Track,
  type Transition,
} from "./schema";

/** Every way to change a timeline. Editor gestures, commands and the agent all go through these. */
export type TimelineOp =
  | {
      op: "addTrack";
      track: { id: string; name?: string; clips?: Clip[] };
      index?: number;
    }
  | { op: "removeTrack"; trackId: string }
  | {
      op: "updateTrack";
      trackId: string;
      /** null removes the name; hidden false shows the track again. */
      changes: { name?: string | null; hidden?: boolean };
    }
  | { op: "insertClip"; trackId: string; clip: Clip; index?: number }
  | { op: "removeClip"; clipId: string }
  | {
      op: "updateClip";
      clipId: string;
      changes: {
        start?: Time;
        duration?: number;
        module?: string;
        /** null removes it. */
        transition?: Transition | null;
        /** null or [] removes them. */
        effects?: Effect[] | null;
        /** When a placed composition reaches each beat; null or {} removes them. */
        beats?: Record<string, Time> | null;
        trackId?: string;
        index?: number;
      };
    }
  | { op: "setParam"; clipId: string; name: string; value?: unknown }
  | { op: "setMarker"; marker: Marker; index?: number }
  | { op: "removeMarker"; markerId: string }
  | { op: "replace"; timeline: Timeline };

export type OpResult = { timeline: Timeline; inverse: TimelineOp };

export class TimelineOpError extends Error {}

const fail = (message: string): never => {
  throw new TimelineOpError(message);
};

const findClip = (timeline: Timeline, clipId: string) => {
  for (let t = 0; t < timeline.tracks.length; t++) {
    const track = timeline.tracks[t] as Track;
    const c = track.clips.findIndex((clip) => clip.id === clipId);
    if (c >= 0)
      return {
        trackIndex: t,
        track,
        clipIndex: c,
        clip: track.clips[c] as Clip,
      };
  }
  const ids = timeline.tracks.flatMap((t) => t.clips.map((c) => c.id));
  return fail(
    `There is no clip "${clipId}".${ids.length ? ` Clips: ${ids.join(", ")}.` : ""}`,
  );
};

const trackIndexOf = (timeline: Timeline, trackId: string): number => {
  const i = timeline.tracks.findIndex((t) => t.id === trackId);
  if (i < 0)
    fail(
      `There is no track "${trackId}". Tracks: ${timeline.tracks.map((t) => t.id).join(", ") || "none"}.`,
    );
  return i;
};

const withTrack = (
  timeline: Timeline,
  index: number,
  track: Track,
): Timeline => ({
  ...timeline,
  tracks: timeline.tracks.map((t, i) => (i === index ? track : t)),
});

const insertAt = <T>(list: readonly T[], item: T, index = list.length): T[] => {
  const copy = [...list];
  copy.splice(Math.max(0, Math.min(index, copy.length)), 0, item);
  return copy;
};

const apply = (timeline: Timeline, op: TimelineOp): OpResult => {
  switch (op.op) {
    case "addTrack": {
      if (timeline.tracks.some((t) => t.id === op.track.id))
        fail(`Track "${op.track.id}" already exists.`);
      const track: Track = { ...op.track, clips: op.track.clips ?? [] };
      return {
        timeline: {
          ...timeline,
          tracks: insertAt(timeline.tracks, track, op.index),
        },
        inverse: { op: "removeTrack", trackId: track.id },
      };
    }
    case "removeTrack": {
      const index = trackIndexOf(timeline, op.trackId);
      return {
        timeline: {
          ...timeline,
          tracks: timeline.tracks.filter((_, i) => i !== index),
        },
        inverse: {
          op: "addTrack",
          track: timeline.tracks[index] as Track,
          index,
        },
      };
    }
    case "updateTrack": {
      const index = trackIndexOf(timeline, op.trackId);
      const track = timeline.tracks[index] as Track;
      const next: Track = { ...track };
      const previous: { name?: string | null; hidden?: boolean } = {};
      if (op.changes.name !== undefined) {
        previous.name = track.name ?? null;
        if (op.changes.name === null) delete next.name;
        else next.name = op.changes.name;
      }
      if (op.changes.hidden !== undefined) {
        previous.hidden = track.hidden ?? false;
        if (op.changes.hidden) next.hidden = true;
        else delete next.hidden;
      }
      return {
        timeline: {
          ...timeline,
          tracks: timeline.tracks.map((t, i) => (i === index ? next : t)),
        },
        inverse: { op: "updateTrack", trackId: op.trackId, changes: previous },
      };
    }
    case "insertClip": {
      const exists = timeline.tracks.some((t) =>
        t.clips.some((c) => c.id === op.clip.id),
      );
      if (exists) fail(`Clip id "${op.clip.id}" is taken; choose another.`);
      const index = trackIndexOf(timeline, op.trackId);
      const track = timeline.tracks[index] as Track;
      return {
        timeline: withTrack(timeline, index, {
          ...track,
          clips: insertAt(track.clips, op.clip, op.index),
        }),
        inverse: { op: "removeClip", clipId: op.clip.id },
      };
    }
    case "removeClip": {
      const found = findClip(timeline, op.clipId);
      return {
        timeline: withTrack(timeline, found.trackIndex, {
          ...found.track,
          clips: found.track.clips.filter((_, i) => i !== found.clipIndex),
        }),
        inverse: {
          op: "insertClip",
          trackId: found.track.id,
          clip: found.clip,
          index: found.clipIndex,
        },
      };
    }
    case "updateClip": {
      const found = findClip(timeline, op.clipId);
      const { trackId, index, ...fields } = op.changes;
      const updated = { ...found.clip, ...fields } as Record<string, unknown>;
      const previous: Record<string, unknown> = {};
      for (const key of Object.keys(fields)) {
        previous[key] = found.clip[key as keyof Clip] ?? null;
        const value = updated[key];
        if (
          value === null ||
          (Array.isArray(value) && value.length === 0) ||
          (key === "beats" &&
            typeof value === "object" &&
            Object.keys(value as object).length === 0)
        )
          delete updated[key];
      }
      const moving =
        (trackId !== undefined && trackId !== found.track.id) ||
        (index !== undefined && index !== found.clipIndex);
      if (!moving) {
        const clips = found.track.clips.map((c, i) =>
          i === found.clipIndex ? (updated as Clip) : c,
        );
        return {
          timeline: withTrack(timeline, found.trackIndex, {
            ...found.track,
            clips,
          }),
          inverse: { op: "updateClip", clipId: op.clipId, changes: previous },
        };
      }
      const removed = withTrack(timeline, found.trackIndex, {
        ...found.track,
        clips: found.track.clips.filter((_, i) => i !== found.clipIndex),
      });
      const target = trackIndexOf(removed, trackId ?? found.track.id);
      const targetTrack = removed.tracks[target] as Track;
      return {
        timeline: withTrack(removed, target, {
          ...targetTrack,
          clips: insertAt(targetTrack.clips, updated as Clip, index),
        }),
        inverse: {
          op: "updateClip",
          clipId: op.clipId,
          changes: {
            ...previous,
            trackId: found.track.id,
            index: found.clipIndex,
          },
        },
      };
    }
    case "setParam": {
      const found = findClip(timeline, op.clipId);
      const params = { ...(found.clip.params ?? {}) };
      const had = op.name in params;
      const old = params[op.name];
      if (op.value === undefined) delete params[op.name];
      else params[op.name] = op.value;
      const clip: Clip = { ...found.clip, params };
      if (Object.keys(params).length === 0) delete clip.params;
      return {
        timeline: withTrack(timeline, found.trackIndex, {
          ...found.track,
          clips: found.track.clips.map((c, i) =>
            i === found.clipIndex ? clip : c,
          ),
        }),
        inverse: had
          ? { op: "setParam", clipId: op.clipId, name: op.name, value: old }
          : { op: "setParam", clipId: op.clipId, name: op.name },
      };
    }
    case "setMarker": {
      const markers = timeline.markers ?? [];
      const at = markers.findIndex((m) => m.id === op.marker.id);
      if (at >= 0) {
        return {
          timeline: {
            ...timeline,
            markers: markers.map((m, i) => (i === at ? op.marker : m)),
          },
          inverse: { op: "setMarker", marker: markers[at] as Marker },
        };
      }
      return {
        timeline: {
          ...timeline,
          markers: insertAt(markers, op.marker, op.index),
        },
        inverse: { op: "removeMarker", markerId: op.marker.id },
      };
    }
    case "removeMarker": {
      const markers = timeline.markers ?? [];
      const at = markers.findIndex((m) => m.id === op.markerId);
      if (at < 0)
        fail(
          `There is no marker "${op.markerId}" in the timeline. (Script markers are changed in script.md.)`,
        );
      const rest = markers.filter((_, i) => i !== at);
      const next: Timeline = { ...timeline, markers: rest };
      if (rest.length === 0 && timeline.markers === undefined)
        delete next.markers;
      return {
        timeline: next,
        inverse: { op: "setMarker", marker: markers[at] as Marker, index: at },
      };
    }
    case "replace":
      return { timeline: op.timeline, inverse: { op: "replace", timeline } };
  }
};

/**
 * Applies one operation and returns the new timeline and the operation that
 * undoes it. Pure: the input is never changed. Throws `TimelineOpError` with a
 * message a person or a model can act on when the operation does not fit.
 */
export const applyOp = (timeline: Timeline, op: TimelineOp): OpResult => {
  const result = apply(timeline, op);
  const check = TimelineSchema.safeParse(result.timeline);
  if (!check.success) {
    const issue = check.error.issues[0];
    fail(
      `That would make the timeline invalid: ${issue ? `${formatPath(issue.path)}: ${issue.message}` : "unknown problem"}`,
    );
  }
  return result;
};
