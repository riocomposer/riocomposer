import { describe, expect, it } from "vitest";
import { History } from "./history";
import { applyOp, type TimelineOp } from "./ops";
import type { Timeline } from "./schema";

const base: Timeline = {
  format: 1,
  markers: [{ id: "drop", at: 4 }],
  tracks: [
    {
      id: "bg",
      clips: [
        {
          id: "sky",
          module: "rect",
          start: 0,
          duration: 8,
          params: { color: "#000000" },
        },
      ],
    },
    {
      id: "fg",
      clips: [{ id: "title", module: "text", start: 1, duration: 3 }],
    },
  ],
};

const ops: TimelineOp[] = [
  { op: "addTrack", track: { id: "music" } },
  { op: "removeTrack", trackId: "fg" },
  { op: "updateTrack", trackId: "fg", changes: { hidden: true } },
  { op: "updateTrack", trackId: "bg", changes: { name: "Back" } },
  {
    op: "insertClip",
    trackId: "fg",
    clip: {
      id: "sub",
      module: "text",
      start: { at: "marker:drop" },
      duration: 1,
    },
    index: 0,
  },
  { op: "removeClip", clipId: "sky" },
  { op: "updateClip", clipId: "title", changes: { start: 2, duration: 4 } },
  { op: "updateClip", clipId: "title", changes: { trackId: "bg", index: 0 } },
  {
    op: "updateClip",
    clipId: "title",
    changes: { transition: { module: "crossfade", duration: 0.5 } },
  },
  {
    op: "updateClip",
    clipId: "title",
    changes: { effects: [{ module: "blur", params: { radius: 4 } }] },
  },
  {
    op: "setParam",
    clipId: "sky",
    name: "color",
    value: {
      keyframes: [
        { t: 0, value: "#000000" },
        { t: 8, value: "#ffffff" },
      ],
    },
  },
  { op: "setParam", clipId: "title", name: "text", value: "Hello" },
  { op: "setParam", clipId: "sky", name: "color" },
  { op: "setMarker", marker: { id: "drop", at: 5 } },
  { op: "setMarker", marker: { id: "brazil", at: { at: "clip:title.end" } } },
  { op: "removeMarker", markerId: "drop" },
  { op: "replace", timeline: { format: 1, tracks: [] } },
];

describe("applyOp", () => {
  for (const op of ops) {
    it(`undoes ${op.op} ${JSON.stringify(op).slice(0, 60)}`, () => {
      const { timeline, inverse } = applyOp(base, op);
      expect(timeline).not.toEqual(base);
      expect(applyOp(timeline, inverse).timeline).toEqual(base);
    });
  }

  it("removes a transition set to null, and undo brings it back", () => {
    const withIt = applyOp(base, {
      op: "updateClip",
      clipId: "title",
      changes: { transition: { module: "wipe", duration: 1 } },
    }).timeline;
    const { timeline, inverse } = applyOp(withIt, {
      op: "updateClip",
      clipId: "title",
      changes: { transition: null },
    });
    const clip = timeline.tracks
      .flatMap((t) => t.clips)
      .find((c) => c.id === "title");
    expect(clip && "transition" in clip).toBe(false);
    expect(applyOp(timeline, inverse).timeline).toEqual(withIt);
  });

  it("refuses a clip id that is taken, saying so", () => {
    expect(() =>
      applyOp(base, {
        op: "insertClip",
        trackId: "bg",
        clip: { id: "title", module: "rect", start: 0, duration: 1 },
      }),
    ).toThrow('Clip id "title" is taken');
  });

  it("refuses a change that makes the timeline invalid", () => {
    expect(() =>
      applyOp(base, {
        op: "updateClip",
        clipId: "sky",
        changes: { duration: -1 },
      }),
    ).toThrow(/invalid/);
  });

  it("lists the clips when one is not found", () => {
    expect(() => applyOp(base, { op: "removeClip", clipId: "nope" })).toThrow(
      "Clips: sky, title.",
    );
  });

  it("never changes its input", () => {
    const copy = JSON.parse(JSON.stringify(base));
    for (const op of ops) applyOp(base, op);
    expect(base).toEqual(copy);
  });
});

describe("History", () => {
  it("undoes and redoes", () => {
    const history = new History();
    const moved = history.apply(
      base,
      { op: "updateClip", clipId: "title", changes: { start: 3 } },
      "Move title",
    );
    const undone = history.undo(moved);
    expect(undone?.timeline).toEqual(base);
    expect(undone?.label).toBe("Move title");
    expect(history.redo(base)?.timeline).toEqual(moved);
  });
});
