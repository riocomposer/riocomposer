import { describe, expect, it } from "vitest";
import { BUILTIN_MODULES } from "./builtinModules";
import { evaluate } from "./evaluate";
import { parseFile } from "./format";
import type { Timeline } from "./schema";

describe("format 2", () => {
  it("reads a format-1 timeline as format 2", () => {
    const result = parseFile(
      "timeline",
      JSON.stringify({ format: 1, tracks: [] }),
    );
    expect(result.value?.format).toBe(4);
    expect(result.upgradedFrom).toBe(1);
  });
});

const twoClips = (transition?: object, overlap = 0): Timeline => ({
  format: 2,
  tracks: [
    {
      id: "t",
      clips: [
        { id: "a", module: "rect", start: 0, duration: 2 + overlap },
        {
          id: "b",
          module: "rect",
          start: 2,
          duration: 2,
          transition: transition as never,
        },
      ],
    },
  ],
});

describe("transitions", () => {
  it("blends from the previous clip, holding its last frame once it has ended", () => {
    const f = evaluate(twoClips({ module: "crossfade", duration: 1 }), 2.5, {
      fps: 10,
    });
    expect(f.layers.map((l) => l.clipId)).toEqual(["b"]);
    const tr = f.layers[0]?.transition;
    expect(tr?.module).toBe("crossfade");
    expect(tr?.progress).toBe(0.5);
    expect(tr?.from.clipId).toBe("a");
    expect(tr?.from.localTime).toBeCloseTo(1.9);
  });

  it("does not draw the previous clip twice while they overlap", () => {
    const f = evaluate(twoClips({ module: "wipe", duration: 1 }, 1), 2.5, {
      fps: 10,
    });
    expect(f.layers.map((l) => l.clipId)).toEqual(["b"]);
    expect(f.layers[0]?.transition?.from.localTime).toBeCloseTo(2.5);
  });

  it("is over after its duration", () => {
    const f = evaluate(twoClips({ module: "crossfade", duration: 1 }), 3.2, {
      fps: 10,
    });
    expect(f.layers[0]?.transition).toBeUndefined();
  });
});

describe("effects", () => {
  it("evaluate their params, keyframes included", () => {
    const timeline: Timeline = {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "rect",
              start: 0,
              duration: 2,
              effects: [
                {
                  module: "blur",
                  params: {
                    radius: {
                      keyframes: [
                        { t: 0, value: 0 },
                        { t: 2, value: 20 },
                      ],
                    },
                  },
                },
              ],
            },
          ],
        },
      ],
    };
    expect(evaluate(timeline, 1, { fps: 30 }).layers[0]?.effects).toEqual([
      { module: "blur", params: { radius: 10 } },
    ]);
  });
});

describe("built-in modules", () => {
  it("draw a rectangle and report its size", () => {
    const calls: string[] = [];
    const ctx = new Proxy(
      {},
      {
        get: (_t, key) =>
          key === "measureText"
            ? () => ({ width: 10 })
            : (...args: unknown[]) =>
                calls.push(`${String(key)}(${args.join(",")})`),
        set: () => true,
      },
    );
    const params = BUILTIN_MODULES.rect?.params.parse({
      width: 300,
      height: 100,
      color: "#ff0000",
    });
    const size = BUILTIN_MODULES.rect?.draw?.({
      cues: {},
      ctx: ctx as never,
      width: 1920,
      height: 1080,
      params: params as never,
      time: 0,
      progress: 0,
      duration: 1,
      image: () => undefined,
    });
    expect(size).toEqual({ width: 300, height: 100 });
    expect(calls).toContain("rect(0,0,300,100)");
  });

  it("are shaders for transitions and effects", () => {
    for (const id of ["crossfade", "wipe", "slide", "blur", "vignette"])
      expect(BUILTIN_MODULES[id]?.shader).toContain("void main()");
  });
});
