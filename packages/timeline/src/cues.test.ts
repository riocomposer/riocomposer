import { describe, expect, it } from "vitest";
import { evaluate, followState } from "./evaluate";
import { resolveTimeline } from "./resolve";
import type { Timeline } from "./schema";
import { parseScript } from "./script";

const beats: Timeline = {
  format: 3,
  markers: [
    { id: "b1", at: 2, cue: { focus: "BR" } },
    { id: "u1", at: 6, cue: { focus: "GB", size: 40 } },
    { id: "plain", at: 7 },
    { id: "b2", at: 10, cue: { focus: "BR" } },
  ],
  tracks: [
    {
      id: "t",
      clips: [
        {
          id: "map",
          module: "world",
          start: 0,
          duration: 12,
          params: {
            focus: {
              follow: "cues",
              transition: 1,
              ease: "linear",
              initial: "world",
            },
            size: {
              follow: "cues",
              transition: 2,
              lead: 0,
              ease: "linear",
              initial: 20,
            },
          },
        },
      ],
    },
  ],
};

const at = (t: number) => evaluate(beats, t, { fps: 10 }).layers[0];

describe("cues", () => {
  it("are collected from markers in time order", () => {
    expect(resolveTimeline(beats).cues.map((c) => c.id)).toEqual([
      "b1",
      "u1",
      "b2",
    ]);
  });

  it("give a following param its initial value before the first cue", () => {
    expect(at(0.5)?.params.focus).toBe("world");
    expect(at(0.5)?.cues?.focus).toEqual({
      from: "world",
      to: "world",
      progress: 1,
    });
  });

  it("arrive on the cue by default, moving over the transition before it", () => {
    expect(at(5.5)?.cues?.focus).toEqual({
      from: "BR",
      to: "GB",
      progress: 0.5,
      cue: "u1",
    });
    expect(at(6)?.cues?.focus).toEqual({
      from: "BR",
      to: "GB",
      progress: 1,
      cue: "u1",
    });
    expect(at(10.2)?.params.focus).toBe("BR");
  });

  it("blend numbers, and start on the cue when lead is 0", () => {
    expect(at(6)?.params.size).toBe(20);
    expect(at(7)?.params.size).toBe(30);
    expect(at(9)?.params.size).toBe(40);
  });

  it("ignore cues that do not name the param", () => {
    expect(
      followState(
        "zoom",
        { follow: "cues", initial: 1 },
        resolveTimeline(beats).cues,
        8,
      ),
    ).toEqual({ from: 1, to: 1, progress: 1 });
  });

  it("come from the script, with or without an id", () => {
    const script = parseScript(
      'One of them is Brazil{#brazil focus=BR}, then the UK{focus=GB zoom=0.5 label="United Kingdom"}.',
    );
    expect(script.markers.map((m) => [m.id, m.cue])).toEqual([
      ["brazil", { focus: "BR" }],
      ["cue-1", { focus: "GB", zoom: 0.5, label: "United Kingdom" }],
    ]);
  });

  it("report a tag they cannot read", () => {
    expect(parseScript("Brazil{focus}").diagnostics[0]?.message).toContain(
      "Cannot read the marker",
    );
  });
});
