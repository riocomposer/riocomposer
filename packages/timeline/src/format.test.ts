import { describe, expect, it } from "vitest";
import { parseFile } from "./format";

const timeline = (extra: object = {}) =>
  JSON.stringify({ format: 1, tracks: [], ...extra });

describe("parseFile", () => {
  it("reads today's format", () => {
    const result = parseFile("timeline", timeline(), "main.rio.json");
    expect(result.diagnostics).toEqual([]);
    expect(result.value?.tracks).toEqual([]);
  });

  it("asks for a format when there is none", () => {
    const result = parseFile("timeline", JSON.stringify({ tracks: [] }));
    expect(result.diagnostics[0]?.message).toContain('"format": 1');
  });

  it("refuses a file made by a newer Rio", () => {
    const result = parseFile("timeline", timeline({ format: 2 }));
    expect(result.newer).toBe(true);
    expect(result.value).toBeUndefined();
    expect(result.diagnostics[0]?.message).toContain("newer Rio");
  });

  it("names the path of a problem", () => {
    const result = parseFile(
      "timeline",
      timeline({
        tracks: [
          {
            id: "t",
            clips: [
              { id: "a", module: "rect", start: 0, duration: 1 },
              { id: "b", module: "rect", start: "x", duration: 1 },
            ],
          },
        ],
      }),
    );
    expect(result.diagnostics[0]?.path).toBe("tracks[0].clips[1].start");
  });

  it("reports broken JSON", () => {
    const result = parseFile("timeline", "{ nope");
    expect(result.diagnostics[0]?.message).toMatch(/^Not valid JSON/);
  });
});
