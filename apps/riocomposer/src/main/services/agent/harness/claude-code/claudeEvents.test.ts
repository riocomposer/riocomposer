import { describe, expect, it } from "vitest";
import type { HarnessEvent } from "../AgentHarness";
import {
  type ClaudeMessage,
  ClaudeStream,
  historyToNeutral,
  toolName,
} from "./claudeEvents";
import recorded from "./lookTool.fixture.json";

/** A real run, recorded from Claude Code: one tool call that returns a picture, then a one-word answer. */
const run = recorded as ClaudeMessage[];

const play = (messages: ClaudeMessage[]) => {
  const stream = new ClaudeStream(() => 1000);
  return {
    stream,
    events: messages.flatMap((m) => stream.handle(m)),
  };
};

describe("ClaudeStream", () => {
  it("turns a recorded run into Rio's events", () => {
    const { events, stream } = play(run);
    const types = events.map((e) => e.type);
    expect(types.filter((t) => t === "message_start")).toHaveLength(2);
    expect(types.at(-1)).toBe("run_settled");
    expect(stream.sessionId).toBe("s1");

    const start = events.find((e) => e.type === "tool_start");
    const end = events.find((e) => e.type === "tool_end");
    expect(start).toMatchObject({
      toolCallId: end && "toolCallId" in end ? end.toolCallId : "",
    });
    expect(end).toMatchObject({
      output: "Frame at 0s:\n[image]",
      isError: false,
    });
    expect(types.indexOf("tool_start")).toBeLessThan(types.indexOf("tool_end"));
  });

  it("shows Rio's tool names, not Claude Code's", () => {
    const { events } = play(run);
    const call = events
      .flatMap((e) =>
        e.type === "message_update"
          ? e.message.role !== "toolResult"
            ? e.message.content
            : []
          : [],
      )
      .find((c) => c.type === "toolCall");
    expect(call).toMatchObject({ type: "toolCall", name: "look" });
    expect(toolName("mcp__rio__riocomposer_run_command")).toBe(
      "riocomposer_run_command",
    );
  });

  it("streams the answer's text into one message", () => {
    const { events } = play(run);
    const last = events
      .filter(
        (e): e is Extract<HarnessEvent, { type: "message_update" }> =>
          e.type === "message_update",
      )
      .at(-1);
    expect(last?.message).toMatchObject({
      role: "assistant",
      content: [{ type: "text", text: "Red." }],
    });
  });

  it("builds a message from the complete one when nothing streamed", () => {
    const { events } = play([
      {
        type: "assistant",
        message: {
          id: "m",
          role: "assistant",
          content: [{ type: "text", text: "Hi" }],
        },
      },
      { type: "result", is_error: false },
    ]);
    expect(events).toEqual([
      {
        type: "message_start",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "Hi" }],
          timestamp: 1000,
        },
      },
      { type: "run_settled" },
    ]);
  });

  it("reports a failed run and still settles it", () => {
    const { events } = play([
      {
        type: "result",
        subtype: "error_during_execution",
        is_error: true,
        errors: ["Not logged in"],
      },
    ]);
    expect(events).toEqual([
      { type: "notice", message: "Not logged in", level: "error" },
      { type: "run_settled" },
    ]);
  });

  it("ignores what subagents say", () => {
    const { events } = play([
      {
        type: "assistant",
        parent_tool_use_id: "t",
        message: { content: [{ type: "text", text: "x" }] },
      },
    ]);
    expect(events).toEqual([]);
  });
});

describe("historyToNeutral", () => {
  it("merges the entries of one API message and keeps tool results", () => {
    expect(
      historyToNeutral([
        { type: "user", message: { role: "user", content: "Look" } },
        {
          type: "assistant",
          message: { id: "a", content: [{ type: "text", text: "Sure" }] },
        },
        {
          type: "assistant",
          message: {
            id: "a",
            content: [
              { type: "tool_use", id: "t1", name: "mcp__rio__look", input: {} },
            ],
          },
        },
        {
          type: "user",
          message: {
            content: [
              {
                type: "tool_result",
                tool_use_id: "t1",
                content: [{ type: "text", text: "ok" }],
              },
            ],
          },
        },
        {
          type: "assistant",
          message: { id: "b", content: [{ type: "text", text: "Red." }] },
        },
      ]),
    ).toEqual([
      { role: "user", content: [{ type: "text", text: "Look" }] },
      {
        role: "assistant",
        content: [
          { type: "text", text: "Sure" },
          { type: "toolCall", id: "t1", name: "look", arguments: {} },
        ],
      },
      { role: "toolResult", toolCallId: "t1", output: "ok", isError: false },
      { role: "assistant", content: [{ type: "text", text: "Red." }] },
    ]);
  });
});
