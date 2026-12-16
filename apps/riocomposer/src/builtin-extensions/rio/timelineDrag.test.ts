import { describe, expect, it } from "vitest";
import { dragClip } from "./timelineDrag";

const clip = { id: "a", module: "rect", start: 1, duration: 2 };

describe("dragClip", () => {
  it("moves a clip and snaps it to a frame", () => {
    expect(
      dragClip(clip, { start: 1, end: 3 }, 0.51, "move", [], 0, 10).changes,
    ).toEqual({ start: 1.5 });
  });

  it("snaps its end to another clip's start", () => {
    const result = dragClip(
      clip,
      { start: 1, end: 3 },
      0.95,
      "move",
      [4],
      0.1,
      30,
    );
    expect(result.span).toEqual({ start: 2, end: 4 });
  });

  it("keeps an anchored clip on its anchor and changes the offset", () => {
    const anchored = { ...clip, start: { at: "marker:brazil", offset: -0.4 } };
    expect(
      dragClip(anchored, { start: 4.2, end: 6.2 }, 0.4, "move", [], 0, 10)
        .changes,
    ).toEqual({ start: { at: "marker:brazil" } });
    expect(
      dragClip(anchored, { start: 4.2, end: 6.2 }, 0.2, "move", [], 0, 10)
        .changes,
    ).toEqual({ start: { at: "marker:brazil", offset: -0.2 } });
  });

  it("changes the duration from the right edge, never below a frame", () => {
    expect(
      dragClip(clip, { start: 1, end: 3 }, 1, "resize", [], 0, 10).changes,
    ).toEqual({ duration: 3 });
    expect(
      dragClip(clip, { start: 1, end: 3 }, -5, "resize", [], 0, 10).changes,
    ).toEqual({ duration: 0.1 });
  });

  it("changes nothing for a click", () => {
    expect(
      dragClip(clip, { start: 1, end: 3 }, 0, "move", [], 0, 10).changes,
    ).toBeUndefined();
  });
});
