import {
  BUILTIN_MODULES,
  compositionOf,
  evaluate,
  type Timeline,
} from "@riocomposer/timeline";
import { describe, expect, it } from "vitest";
import { planAssets, planFrame } from "./plan";

const lookup = (id: string) => BUILTIN_MODULES[id];

const square: Timeline = {
  format: 2,
  tracks: [
    {
      id: "bg",
      clips: [
        {
          id: "bg",
          module: "rect",
          start: 0,
          duration: 4,
          params: { width: 1920, height: 1080, color: "#111111" },
        },
      ],
    },
    {
      id: "fg",
      clips: [
        {
          id: "sq",
          module: "rect",
          start: 0,
          duration: 4,
          params: {
            color: "#3b82f6",
            x: {
              keyframes: [
                { t: 0, value: 0 },
                { t: 4, value: 1320 },
              ],
            },
            opacity: {
              keyframes: [
                { t: 0, value: 0 },
                { t: 1, value: 1 },
              ],
            },
          },
        },
      ],
    },
  ],
};

const at = (t: number, timeline = square) =>
  planFrame(evaluate(timeline, t, { fps: 30 }).layers, lookup);

describe("planFrame", () => {
  it("keeps a still layer's key from frame to frame", () => {
    expect(at(0.5).layers[0]?.key).toBe(at(2).layers[0]?.key);
  });

  it("keeps a moving, fading layer's key: only its transform changes", () => {
    const a = at(0.5).layers[1];
    const b = at(2).layers[1];
    expect(a?.key).toBe(b?.key);
    expect(a?.transform.x).toBe(165);
    expect(b?.transform.x).toBe(660);
    expect(a?.transform.opacity).toBe(0.5);
  });

  it("applies the module's defaults", () => {
    expect(at(1).layers[1]?.params).toEqual({
      width: 200,
      height: 200,
      color: "#3b82f6",
      radius: 0,
    });
  });

  it("changes the key when a drawn param changes", () => {
    const recoloured: Timeline = JSON.parse(JSON.stringify(square));
    (recoloured.tracks[1]?.clips[0]?.params as Record<string, unknown>).color =
      "#ff0000";
    expect(at(1, recoloured).layers[1]?.key).not.toBe(at(1).layers[1]?.key);
  });

  it("names modules it cannot find and leaves their layers out", () => {
    const odd: Timeline = {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "nope",
              start: 0,
              duration: 1,
              effects: [{ module: "rect" }],
            },
          ],
        },
      ],
    };
    const plan = at(0.5, odd);
    expect(plan.layers).toEqual([]);
    expect(plan.missing).toEqual(["nope"]);
  });

  it("plans both sides of a transition and the assets they need", () => {
    const tl: Timeline = {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "image",
              start: 0,
              duration: 2,
              params: { src: "assets/a.png" },
            },
            {
              id: "b",
              module: "image",
              start: 2,
              duration: 2,
              params: { src: "assets/b.png" },
              transition: { module: "wipe", duration: 1 },
            },
          ],
        },
      ],
    };
    const plan = at(2.5, tl);
    expect(plan.layers[0]?.transition?.from.clipId).toBe("a");
    expect(plan.layers[0]?.transition?.params).toEqual({
      angle: 0,
      softness: 0.08,
    });
    expect(planAssets(plan).sort()).toEqual(["assets/a.png", "assets/b.png"]);
  });
});

describe("a param out of its schema", () => {
  const timeline = (params: Record<string, unknown>): Timeline => ({
    format: 3,
    tracks: [
      {
        id: "t",
        clips: [{ id: "c", module: "rect", start: 0, duration: 2, params }],
      },
    ],
  });
  const layerAt = (params: Record<string, unknown>) =>
    planFrame(evaluate(timeline(params), 1, { fps: 30 }).layers, lookup)
      .layers[0];

  it("is clamped to its bound, and the other params keep their defaults", () => {
    const layer = layerAt({ radius: -5 });
    expect(layer?.params.radius).toBe(0);
    expect(layer?.params.color).toBe("#ffffff");
    expect(layer?.params.width).toBe(200);
  });

  it("takes its default when it is not a number out of range", () => {
    const layer = layerAt({ width: "wide", color: "#ff0000" });
    expect(layer?.params.width).toBe(200);
    expect(layer?.params.color).toBe("#ff0000");
  });
});

describe("a placed composition", () => {
  const compositions = {
    sq: compositionOf({
      ...square,
      markers: [{ id: "go", at: 2, beat: true }],
    }),
  };
  const main = (beats?: Record<string, number>): Timeline => ({
    format: 4,
    tracks: [
      {
        id: "t",
        clips: [
          {
            id: "c",
            module: "sq",
            start: 0,
            duration: 8,
            params: { x: 50, opacity: 0.5 },
            ...(beats ? { beats } : {}),
          },
        ],
      },
    ],
  });
  const planAt = (t: number, beats?: Record<string, number>) =>
    planFrame(
      evaluate(main(beats), t, { fps: 10, compositions }).layers,
      lookup,
    ).layers[0];

  it("is one layer with its transform, its children drawn inside", () => {
    const layer = planAt(1);
    expect(layer?.transform.x).toBe(50);
    expect(layer?.transform.opacity).toBe(0.5);
    expect(layer?.children?.map((c) => c.clipId)).toEqual(["c/bg", "c/sq"]);
  });

  it("keeps its picture while a beat holds, and changes it when the inside moves", () => {
    expect(planAt(3, { go: 6 })?.key).toBe(planAt(5, { go: 6 })?.key);
    expect(planAt(1)?.key).not.toBe(planAt(1.5)?.key);
  });
});
