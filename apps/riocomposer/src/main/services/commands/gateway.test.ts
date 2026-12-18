import {
  CommandRouter,
  content,
  defineCommand,
  image,
  text,
} from "@riocomposer/core";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createGateway, describeArgs, toGatewayResult } from "./gateway";

describe("toGatewayResult", () => {
  it("passes pictures through as images", () => {
    expect(
      toGatewayResult("rio.look", content(text("at 1s"), image("AAAA"))),
    ).toEqual({
      text: "at 1s",
      images: [{ data: "AAAA", mimeType: "image/png" }],
    });
  });

  it("sends anything else as JSON", () => {
    expect(toGatewayResult("x", { a: 1 }).text).toBe('{"a":1}');
    expect(toGatewayResult("x", undefined).text).toBe("Ran x.");
  });
});

describe("the gateway", () => {
  const router = new CommandRouter();
  router.register(
    defineCommand({
      id: "rio.seek",
      title: "Go To Time",
      args: z.object({ time: z.number().min(0).describe("Seconds.") }),
      execute: ({ time }) => ({ time }),
    }),
    "rio",
  );
  const gateway = createGateway(router, { kind: "agent", agent: "test" });

  it("lists commands with their arguments", async () => {
    expect(await gateway.list("seek")).toBe(
      "- rio.seek: Go To Time [{ time: number (Seconds.) }]",
    );
  });

  it("reports errors as results the agent can read", async () => {
    const result = await gateway.run("rio.seek", { time: "soon" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("Wrong arguments for rio.seek");
    expect((await gateway.run("nope", {})).text).toBe("No command nope.");
  });

  it("describes enums and optional arguments", () => {
    expect(
      describeArgs({
        properties: { part: { enum: ["left", "right"] } },
        required: [],
      }),
    ).toBe('{ part?: "left"|"right" }');
  });
});
