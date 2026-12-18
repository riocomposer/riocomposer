import type { ChatMessage, ChatPart } from "@riocomposer/sdk";
import { expect, it } from "vitest";
import { partGap, spacing, visibleMessages } from "./spacing";

const tool: ChatPart = {
  type: "toolCall",
  toolCallId: "1",
  toolName: "read_file",
  args: {},
  status: "done",
};
const text: ChatPart = { type: "text", text: "Done" };
const blank: ChatPart = { type: "thinking", text: " " };
const message = (...parts: ChatPart[]): ChatMessage => ({
  role: "assistant",
  parts,
  id: "a",
  timestamp: 0,
});

it("uses the same spacing across and within assistant messages", () => {
  for (const [a, b, gap] of [
    [tool, tool, "mt-2"],
    [text, tool, "mt-4"],
    [tool, text, "mt-4"],
    [text, text, "mt-4"],
  ] as const) {
    expect(partGap(a, b)).toBe(gap);
    expect(spacing(message(a), message(b))).toBe(gap);
  }
});
it("ignores empty parts and messages while preserving errors and speaker boundaries", () => {
  const error = { ...message(), error: "Failed" };
  const user: ChatMessage = { ...message(text), role: "user" };
  const rows = visibleMessages([
    message(tool, blank),
    message(),
    message(blank),
    message({ type: "text", text: "\n" }, tool),
    error,
    user,
  ]);
  expect(rows).toEqual([message(tool), message(tool), error, user]);
  expect(spacing(rows[0], rows[1] as ChatMessage)).toBe("mt-2");
  expect(spacing(rows[1], error)).toBe("mt-4");
  expect(spacing(error, user)).toBe("mt-6");
  expect(spacing(user, message(tool))).toBe("mt-6");
});
