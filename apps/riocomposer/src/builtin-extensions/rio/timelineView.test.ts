import { describe, expect, it } from "vitest";
import {
  clampZoom,
  fitZoom,
  scrollKeeping,
  tickLabel,
  tickStep,
  timecode,
  zoomFromDrag,
} from "./timelineView";

describe("timeline view", () => {
  it("zooms in when the ruler is dragged down and out when dragged up, symmetrically", () => {
    expect(zoomFromDrag(100, 80)).toBeCloseTo(271.8, 1);
    expect(zoomFromDrag(zoomFromDrag(100, 80), -80)).toBeCloseTo(100);
  });

  it("keeps the grabbed time under the pointer", () => {
    expect(scrollKeeping(10, 300, 50)).toBe(200);
    expect(scrollKeeping(1, 300, 50)).toBe(0);
  });

  it("stops between half the fitting zoom and 60 pixels a frame", () => {
    const fit = fitZoom(1000, 20);
    expect(fit).toBe(50);
    expect(clampZoom(1, fit, 30)).toBe(25);
    expect(clampZoom(10_000, fit, 30)).toBe(1800);
  });

  it("labels ticks far enough apart", () => {
    expect(tickStep(50)).toBe(2);
    expect(tickStep(1000)).toBe(0.1);
    expect([tickLabel(4), tickLabel(0.5), tickLabel(65)]).toEqual([
      "4s",
      "0.5s",
      "1:05",
    ]);
  });

  it("writes timecode in frames", () => {
    expect(timecode(62.5, 30)).toBe("01:02:15");
    expect(timecode(0.999, 30)).toBe("00:01:00");
  });
});
