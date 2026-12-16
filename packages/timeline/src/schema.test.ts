import { describe, expect, it } from "vitest";
import { jsonSchemas, TimelineSchema } from "./schema";

const brazilTimeline = {
  $schema: "../../../.rio/schemas/timeline.schema.json",
  format: 1,
  markers: [{ id: "drop", at: 4 }],
  tracks: [
    {
      id: "main",
      clips: [
        {
          id: "map",
          module: "world-map",
          start: 0,
          duration: 20,
          params: {
            focus: {
              keyframes: [
                { t: 0, value: "world" },
                {
                  t: { at: "marker:brazil", offset: -0.4 },
                  value: "brazil",
                  ease: "inOut",
                },
              ],
            },
          },
        },
      ],
    },
  ],
};

describe("TimelineSchema", () => {
  it("accepts the Brazil timeline", () => {
    expect(TimelineSchema.safeParse(brazilTimeline).success).toBe(true);
  });

  it("accepts a clip anchored to a marker", () => {
    const doc = {
      format: 1,
      tracks: [
        {
          id: "t",
          clips: [
            { id: "a", module: "rect", start: { at: "marker:x" }, duration: 1 },
          ],
        },
      ],
    };
    expect(TimelineSchema.safeParse(doc).success).toBe(true);
  });

  it("rejects an anchor it cannot read, naming where", () => {
    const doc = {
      format: 1,
      tracks: [
        {
          id: "t",
          clips: [
            { id: "a", module: "rect", start: { at: "nonsense" }, duration: 1 },
          ],
        },
      ],
    };
    const result = TimelineSchema.safeParse(doc);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual([
      "tracks",
      0,
      "clips",
      0,
      "start",
      "at",
    ]);
  });

  it("produces a JSON Schema for editors", () => {
    const schema = jsonSchemas().timeline;
    expect(schema.properties).toHaveProperty("tracks");
  });
});
