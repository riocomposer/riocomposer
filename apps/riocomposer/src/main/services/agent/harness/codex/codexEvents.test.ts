import { describe, expect, it } from "vitest";
import { type CodexEvent, CodexTurn } from "./codexEvents";

/** A turn as the Codex SDK streams it: a tool call that returns a picture, then the answer. */
const turn: CodexEvent[] = [
  { type: "thread.started", thread_id: "th1" },
  { type: "turn.started" },
  {
    type: "item.started",
    item: {
      id: "i1",
      type: "mcp_tool_call",
      server: "rio",
      tool: "look",
      arguments: { t: 1 },
      status: "in_progress",
    },
  },
  {
    type: "item.completed",
    item: {
      id: "i1",
      type: "mcp_tool_call",
      server: "rio",
      tool: "look",
      arguments: { t: 1 },
      status: "completed",
      result: {
        content: [{ type: "text", text: "Frame:" }, { type: "image" }],
      },
    },
  },
  {
    type: "item.updated",
    item: { id: "i2", type: "agent_message", text: "Bl" },
  },
  {
    type: "item.completed",
    item: { id: "i2", type: "agent_message", text: "Blue." },
  },
  { type: "turn.completed" },
];

describe("CodexTurn", () => {
  it("turns a Codex turn into Rio's events and remembers it", () => {
    const codex = new CodexTurn(() => 5);
    const events = turn.flatMap((e) => codex.handle(e));
    expect(codex.threadId).toBe("th1");
    expect(events.map((e) => e.type)).toEqual([
      "message_start",
      "tool_start",
      "tool_end",
      "message_start",
      "message_update",
    ]);
    expect(events[1]).toEqual({
      type: "tool_start",
      toolCallId: "i1",
      args: { t: 1 },
    });
    expect(events[2]).toMatchObject({
      output: "Frame:\n[image]",
      isError: false,
      durationMs: 0,
    });
    expect(codex.history).toEqual([
      {
        role: "assistant",
        content: [
          { type: "toolCall", id: "i1", name: "look", arguments: { t: 1 } },
        ],
        timestamp: 5,
      },
      {
        role: "toolResult",
        toolCallId: "i1",
        output: "Frame:\n[image]",
        isError: false,
      },
      {
        role: "assistant",
        content: [{ type: "text", text: "Blue." }],
        timestamp: 5,
      },
    ]);
  });

  it("shows a shell command as a failed tool when it fails", () => {
    const codex = new CodexTurn(() => 0);
    const events = codex.handle({
      type: "item.completed",
      item: {
        id: "c",
        type: "command_execution",
        command: "ls",
        aggregated_output: "nope",
        exit_code: 1,
        status: "failed",
      },
    });
    expect(events.at(-1)).toMatchObject({
      type: "tool_end",
      output: "nope",
      isError: true,
    });
    expect(events[0]).toMatchObject({
      message: { content: [{ name: "shell", arguments: { command: "ls" } }] },
    });
  });

  it("reports a failed turn", () => {
    const codex = new CodexTurn();
    expect(
      codex.handle({
        type: "turn.failed",
        error: { message: "401 Unauthorized" },
      }),
    ).toEqual([]);
    expect(codex.error).toBe("401 Unauthorized");
  });
});
