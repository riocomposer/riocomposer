import type { Clip, Time, Track } from "@riocomposer/timeline";
import { describe, expect, it } from "vitest";
import {
  clipKeyTimes,
  moveKeyframe,
  type Resolve,
  removeKeyframe,
  setEase,
  toggleKeyframe,
  trackRows,
} from "./keyframeRows";

const markers: Record<string, number> = { m: 3 };
const resolve: Resolve = (t: Time) => {
  if (typeof t === "number") return t;
  const id = t.at.startsWith("marker:") ? t.at.slice(7) : "";
  const at = markers[id];
  return at === undefined ? undefined : at + (t.offset ?? 0);
};

const a: Clip = {
  id: "a",
  module: "rect",
  start: 0,
  duration: 2,
  params: {
    x: {
      keyframes: [
        { t: 0, value: 0 },
        { t: 1, value: 100, ease: "out" },
      ],
    },
  },
};
const b: Clip = {
  id: "b",
  module: "rect",
  start: 2,
  duration: 3,
  params: {
    x: { keyframes: [{ t: 0.5, value: 10 }] },
    opacity: { bind: "clip.progress" },
  },
};
const track: Track = { id: "t", clips: [a, b] };
const spans = { a: { start: 0, end: 2 }, b: { start: 2, end: 5 } };

describe("trackRows", () => {
  it("makes one row per param across the track's clips", () => {
    const rows = trackRows(track, spans, resolve);
    expect(rows.map((r) => r.param)).toEqual(["x", "opacity"]);
    const [x, opacity] = rows;
    expect(x?.keys.map((k) => [k.clipId, k.time])).toEqual([
      ["a", 0],
      ["a", 1],
      ["b", 2.5],
    ]);
    expect(x?.keys[1]?.ease).toBe("out");
    expect(opacity?.keys).toEqual([]);
    expect(opacity?.driven).toEqual([
      { clipId: "b", start: 2, end: 5, label: "bind clip.progress" },
    ]);
  });

  it("places an anchored keyframe at its anchor and leaves out one that does not resolve", () => {
    const clip: Clip = {
      id: "c",
      module: "rect",
      start: 0,
      duration: 10,
      params: {
        y: {
          keyframes: [
            { t: { at: "marker:m", offset: 0.5 }, value: 1 },
            { t: { at: "marker:gone" }, value: 2 },
          ],
        },
      },
    };
    const rows = trackRows(
      { id: "u", clips: [clip] },
      { c: { start: 0, end: 10 } },
      resolve,
    );
    expect(rows[0]?.keys.map((k) => [k.index, k.time])).toEqual([[0, 3.5]]);
  });

  it("skips a clip that is not placed", () => {
    expect(trackRows(track, { a: null, b: spans.b }, resolve)[0]?.keys).toEqual(
      [{ clipId: "b", param: "x", index: 0, time: 2.5, ease: undefined }],
    );
  });
});

describe("clipKeyTimes", () => {
  it("lists a clip's keyframe times once each, in order", () => {
    const clip: Clip = {
      ...a,
      params: { ...a.params, y: { keyframes: [{ t: 1, value: 0 }] } },
    };
    expect(clipKeyTimes(clip, spans.a, resolve)).toEqual([0, 1]);
  });
});

describe("moveKeyframe", () => {
  const clip: Clip = {
    id: "c",
    module: "rect",
    start: 2,
    duration: 4,
    params: {
      x: {
        keyframes: [
          { t: 0, value: 0 },
          { t: 1, value: 1 },
          { t: 2, value: 2 },
        ],
      },
    },
  };
  const span = { start: 2, end: 6 };

  it("moves a keyframe and snaps it to a frame", () => {
    const moved = moveKeyframe(clip, span, "x", 1, 0.52, [], 0, 10, resolve);
    expect(moved.time).toBe(3.5);
    expect(moved.value?.keyframes[1]).toEqual({ t: 1.5, value: 1 });
  });

  it("keeps the keyframes in time order when one passes another", () => {
    const moved = moveKeyframe(clip, span, "x", 0, 1.5, [], 0, 10, resolve);
    expect(moved.value?.keyframes.map((k) => k.value)).toEqual([1, 0, 2]);
  });

  it("stays inside its clip", () => {
    expect(moveKeyframe(clip, span, "x", 1, -10, [], 0, 10, resolve).time).toBe(
      2,
    );
    expect(moveKeyframe(clip, span, "x", 1, 10, [], 0, 10, resolve).time).toBe(
      6,
    );
  });

  it("snaps to a candidate", () => {
    expect(
      moveKeyframe(clip, span, "x", 1, 0.45, [3.5], 0.1, 30, resolve).time,
    ).toBe(3.5);
  });

  it("keeps an anchored keyframe on its anchor and changes the offset", () => {
    const anchored: Clip = {
      ...clip,
      start: 0,
      params: {
        x: { keyframes: [{ t: { at: "marker:m", offset: 0.5 }, value: 1 }] },
      },
    };
    const moved = moveKeyframe(
      anchored,
      { start: 0, end: 10 },
      "x",
      0,
      0.4,
      [],
      0,
      10,
      resolve,
    );
    expect(moved.time).toBe(3.9);
    expect(moved.value?.keyframes[0]?.t).toEqual({
      at: "marker:m",
      offset: 0.9,
    });
  });

  it("returns no value when nothing moved", () => {
    expect(
      moveKeyframe(clip, span, "x", 1, 0.01, [], 0, 10, resolve).value,
    ).toBeUndefined();
  });
});

describe("removeKeyframe", () => {
  it("removes one keyframe", () => {
    expect(removeKeyframe(a, "x", 0)).toEqual({
      keyframes: [{ t: 1, value: 100, ease: "out" }],
    });
  });

  it("turns the last keyframe into a plain value", () => {
    expect(removeKeyframe(b, "x", 0)).toBe(10);
  });
});

describe("setEase", () => {
  it("sets how the value arrives at a keyframe", () => {
    expect(setEase(a, "x", 0, "inOut").keyframes[0]).toEqual({
      t: 0,
      value: 0,
      ease: "inOut",
    });
  });

  it("drops the field for linear, the default", () => {
    expect(setEase(a, "x", 1, "linear").keyframes[1]).toEqual({
      t: 1,
      value: 100,
    });
  });
});

describe("toggleKeyframe", () => {
  it("removes the keyframe under the playhead", () => {
    expect(toggleKeyframe(a, spans.a, "x", 1.01, 50, 30, resolve)).toEqual({
      keyframes: [{ t: 0, value: 0 }],
    });
  });

  it("adds one where there is none, in order", () => {
    expect(toggleKeyframe(a, spans.a, "x", 0.5, 50, 30, resolve)).toEqual({
      keyframes: [
        { t: 0, value: 0 },
        { t: 0.5, value: 50 },
        { t: 1, value: 100, ease: "out" },
      ],
    });
  });

  it("animates a plain param", () => {
    const plain: Clip = { ...a, params: { y: 7 } };
    expect(toggleKeyframe(plain, spans.a, "y", 1, 7, 30, resolve)).toEqual({
      keyframes: [{ t: 1, value: 7 }],
    });
  });
});
