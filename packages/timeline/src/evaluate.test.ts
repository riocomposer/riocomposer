import { describe, expect, it } from "vitest";
import { evaluate, frameAt } from "./evaluate";
import { interpolateValue } from "./interpolate";
import { resolveTimeline } from "./resolve";
import type { Clip, Timeline } from "./schema";

const clip = (id: string, extra: Partial<Clip> = {}): Clip => ({
  id,
  module: "rect",
  start: 0,
  duration: 2,
  ...extra,
});
const tl = (...tracks: Clip[][]): Timeline => ({
  format: 1,
  tracks: tracks.map((clips, i) => ({ id: `t${i}`, clips })),
});

describe("resolveTimeline", () => {
  it("starts a clip after another ends", () => {
    const r = resolveTimeline(
      tl([clip("a"), clip("b", { start: { at: "clip:a.end", offset: 0.5 } })]),
    );
    expect(r.clips.get("b")).toEqual({ start: 2.5, end: 4.5 });
  });

  it("reports a circle and places neither clip", () => {
    const r = resolveTimeline(
      tl([
        clip("a", { start: { at: "clip:b.end" } }),
        clip("b", { start: { at: "clip:a.end" } }),
      ]),
    );
    expect(r.clips.get("a")).toBeUndefined();
    expect(r.clips.get("b")).toBeUndefined();
    expect(r.diagnostics.some((d) => d.message.includes("circle"))).toBe(true);
  });

  it("does not place a clip on an unknown marker", () => {
    const r = resolveTimeline(
      tl([clip("a", { start: { at: "marker:nope" } })]),
    );
    expect(r.clips.get("a")).toBeUndefined();
    expect(r.diagnostics[0]?.message).toContain('no marker "nope"');
  });

  it("refuses a marker id the script already uses", () => {
    const r = resolveTimeline(
      { format: 1, markers: [{ id: "brazil", at: 1 }], tracks: [] },
      { brazil: 7 },
    );
    expect(r.diagnostics[0]?.message).toContain("defined twice");
  });
});

describe("evaluate", () => {
  it("draws nothing from a hidden track", () => {
    const timeline = tl([clip("a")], [clip("b")]);
    const hidden: Timeline = {
      ...timeline,
      tracks: timeline.tracks.map((t, i) =>
        i === 0 ? { ...t, hidden: true } : t,
      ),
    };
    expect(
      evaluate(hidden, 1, { fps: 30 }).layers.map((l) => l.clipId),
    ).toEqual(["b"]);
  });

  it("focuses on Brazil just before the word", () => {
    const map = clip("map", {
      duration: 20,
      params: {
        zoom: {
          keyframes: [
            { t: 0, value: 1 },
            {
              t: { at: "marker:brazil", offset: -0.5 },
              value: 3,
              ease: "inOut",
            },
          ],
        },
      },
    });
    const ctx = { fps: 30, markers: { brazil: 7.5 } };
    expect(evaluate(tl([map]), 7, ctx).layers[0]?.params.zoom).toBe(3);
    expect(evaluate(tl([map]), 3.5, ctx).layers[0]?.params.zoom).toBe(2);
  });

  it("snaps to the frame", () => {
    const f = evaluate(tl([clip("a")]), 0.51, { fps: 10 });
    expect(f.frame).toBe(5);
    expect(f.time).toBe(0.5);
  });

  it("draws tracks back to front and leaves out clips that are over", () => {
    const f = evaluate(
      tl(
        [clip("back", { duration: 5 })],
        [clip("front")],
        [clip("gone", { duration: 1 })],
      ),
      1.5,
      { fps: 30 },
    );
    expect(f.layers.map((l) => l.clipId)).toEqual(["back", "front"]);
  });

  it("binds to the clip's progress", () => {
    const f = evaluate(
      tl([
        clip("a", {
          params: { x: { bind: "clip.progress", map: { to: [0, 100] } } },
        }),
      ]),
      1,
      { fps: 30 },
    );
    expect(f.layers[0]?.params.x).toBe(50);
  });

  it("ignores a keyframe whose anchor is unknown, and says so", () => {
    const f = evaluate(
      tl([
        clip("a", {
          params: {
            x: {
              keyframes: [
                { t: 0, value: 1 },
                { t: { at: "marker:x" }, value: 2 },
              ],
            },
          },
        }),
      ]),
      1,
      { fps: 30 },
    );
    expect(f.layers[0]?.params.x).toBe(1);
    expect(f.diagnostics.some((d) => d.path?.endsWith("keyframes[1].t"))).toBe(
      true,
    );
  });
});

describe("interpolateValue", () => {
  it("blends colours and objects, and steps strings", () => {
    expect(interpolateValue("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(interpolateValue({ x: 0, y: 10 }, { x: 10, y: 20 }, 0.5)).toEqual({
      x: 5,
      y: 15,
    });
    expect(interpolateValue("world", "brazil", 0.9)).toBe("world");
  });
});

describe("frameAt", () => {
  it("is the frame a time falls in, not the nearest one", () => {
    expect(frameAt(6.99, 30)).toBe(209);
    expect(frameAt(209 / 30, 30)).toBe(209);
    expect(frameAt(0, 30)).toBe(0);
  });

  it("keeps the clips of the last frame on screen just before the end", () => {
    const timeline: Timeline = {
      format: 3,
      tracks: [
        {
          id: "t",
          clips: [{ id: "c", module: "rect", start: 0, duration: 7 }],
        },
      ],
    };
    const frame = evaluate(timeline, 6.99, { fps: 30 });
    expect(frame.frame).toBe(209);
    expect(frame.layers.map((l) => l.clipId)).toEqual(["c"]);
  });
});
