import { describe, expect, it } from "vitest";
import {
  type Beat,
  compositionOf,
  compositionTime,
  earlyBeats,
  placedDuration,
} from "./composition";
import { evaluate } from "./evaluate";
import type { Timeline } from "./schema";

const beats: Beat[] = [
  { id: "a", at: 2 },
  { id: "b", at: 4 },
];

describe("compositionTime", () => {
  it("plays straight through with no triggers", () => {
    expect(compositionTime(3, beats, {}, 10)).toBe(3);
  });

  it("holds at a beat until its trigger, then plays on from it", () => {
    const triggers = { a: 5 };
    expect(compositionTime(1, beats, triggers, 10)).toBe(1);
    expect(compositionTime(2, beats, triggers, 10)).toBe(2);
    expect(compositionTime(4.9, beats, triggers, 10)).toBe(2);
    expect(compositionTime(5, beats, triggers, 10)).toBe(2);
    expect(compositionTime(6, beats, triggers, 10)).toBe(3);
  });

  it("plays through a beat that has no trigger", () => {
    expect(compositionTime(6, beats, { b: 10 }, 10)).toBe(4);
    expect(compositionTime(3, beats, { b: 10 }, 10)).toBe(3);
  });

  it("jumps to a beat triggered before it is reached", () => {
    expect(compositionTime(0.5, beats, { a: 1 }, 10)).toBe(0.5);
    expect(compositionTime(1, beats, { a: 1 }, 10)).toBe(2);
    expect(earlyBeats(beats, { a: 1 })).toEqual([{ id: "a", cut: 1 }]);
    expect(earlyBeats(beats, { a: 3 })).toEqual([]);
  });

  it("holds the last frame after the end", () => {
    expect(compositionTime(20, beats, {}, 9.9)).toBe(9.9);
  });

  it("holds on the frame before the beat when given a frame length", () => {
    expect(compositionTime(4, beats, { a: 5 }, 10, 0.1)).toBeCloseTo(1.9);
    expect(compositionTime(5, beats, { a: 5 }, 10, 0.1)).toBe(2);
  });

  it("chains holds", () => {
    const triggers = { a: 3, b: 10 };
    expect(compositionTime(4, beats, triggers, 10)).toBe(3);
    expect(compositionTime(8, beats, triggers, 10)).toBe(4);
    expect(compositionTime(11, beats, triggers, 10)).toBe(5);
  });
});

const chart: Timeline = {
  format: 4,
  markers: [
    { id: "china", at: 1, beat: true },
    { id: "india", at: 3, beat: true },
  ],
  tracks: [
    {
      id: "bars",
      clips: [
        {
          id: "china-bar",
          module: "rect",
          start: { at: "marker:china" },
          duration: 4,
        },
        {
          id: "india-bar",
          module: "rect",
          start: { at: "marker:india" },
          duration: 2,
        },
      ],
    },
  ],
};

const main = (clip: object = {}): Timeline => ({
  format: 4,
  markers: [{ id: "say-india", at: 12 }],
  tracks: [
    {
      id: "t",
      clips: [
        {
          id: "chart",
          module: "chart",
          start: 2,
          duration: 20,
          params: { x: 10 },
          ...clip,
        },
      ],
    },
  ],
});

describe("compositions", () => {
  const compositions = { chart: compositionOf(chart, "chart.rio.json") };

  it("knows its length and beats", () => {
    expect(compositions.chart.duration).toBe(5);
    expect(compositions.chart.beats.map((b) => b.id)).toEqual([
      "china",
      "india",
    ]);
    expect(placedDuration(compositions.chart, { india: 10 })).toBe(12);
  });

  it("draws its layers as the clip's children, with ids under the clip", () => {
    const f = evaluate(main(), 4.5, { fps: 10, compositions });
    expect(f.layers).toHaveLength(1);
    expect(f.layers[0]?.params.x).toBe(10);
    expect(f.layers[0]?.children?.map((l) => l.clipId)).toEqual([
      "chart/china-bar",
    ]);
  });

  it("holds at a beat until the anchor in the placing timeline", () => {
    const clip = { beats: { india: { at: "marker:say-india" } } };
    const held = evaluate(main(clip), 8, { fps: 10, compositions });
    expect(held.layers[0]?.children?.map((l) => l.clipId)).toEqual([
      "chart/china-bar",
    ]);
    const after = evaluate(main(clip), 12.5, { fps: 10, compositions });
    expect(after.layers[0]?.children?.map((l) => l.clipId)).toEqual([
      "chart/china-bar",
      "chart/india-bar",
    ]);
    expect(after.layers[0]?.children?.[1]?.localTime).toBeCloseTo(0.5);
  });

  it("reports a beat time it cannot resolve", () => {
    const clip = { beats: { india: { at: "marker:nope" } } };
    const f = evaluate(main(clip), 3, { fps: 10, compositions });
    expect(f.diagnostics.some((d) => d.path?.includes("beats.india"))).toBe(
      true,
    );
  });

  it("refuses a composition that places itself", () => {
    const loop: Timeline = {
      format: 4,
      tracks: [
        {
          id: "t",
          clips: [{ id: "again", module: "loop", start: 0, duration: 1 }],
        },
      ],
    };
    const f = evaluate(main({ module: "loop" }), 2.5, {
      fps: 10,
      compositions: { loop: compositionOf(loop) },
    });
    expect(f.layers[0]?.children?.[0]?.children).toBeUndefined();
    expect(f.diagnostics.some((d) => d.message.includes("places itself"))).toBe(
      true,
    );
  });
});
