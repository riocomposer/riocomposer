import { describe, expect, it } from "vitest";
import { placeCard } from "./placeCard";

const viewport = { width: 1000, height: 800 };
const card = { width: 300, height: 120 };
const trigger = (top: number, left: number) => ({
  top,
  left,
  width: 60,
  height: 16,
});

describe("placeCard", () => {
  it("opens below the trigger, aligned to its left edge", () => {
    expect(placeCard(trigger(100, 200), card, viewport)).toEqual({
      top: 122,
      left: 200,
      side: "below",
    });
  });

  it("flips above when it does not fit below and there is more room above", () => {
    const placed = placeCard(trigger(740, 200), card, viewport);
    expect(placed.side).toBe("above");
    expect(placed.top).toBe(740 - 6 - 120);
  });

  it("stays below when there is no more room above either", () => {
    expect(
      placeCard(trigger(30, 200), { width: 300, height: 900 }, viewport).side,
    ).toBe("below");
  });

  it("stays inside the viewport horizontally", () => {
    expect(placeCard(trigger(100, 900), card, viewport).left).toBe(692);
    expect(placeCard(trigger(100, -50), card, viewport).left).toBe(8);
  });

  it("never goes above the top edge", () => {
    expect(
      placeCard(trigger(0, 10), { width: 300, height: 5000 }, viewport).top,
    ).toBeGreaterThanOrEqual(8);
  });
});
