import { describe, expect, it, vi } from "vitest";
import { MAIN_CHAT } from "../../common/agentChats";
import { AgentChatsState } from "./AgentChatsState";

describe("AgentChatsState", () => {
  it("starts fresh sessions without changing the widget identity", async () => {
    const start = vi.fn(async () => {});
    const state = new AgentChatsState(start);
    expect(await state.open()).toBe(MAIN_CHAT);
    expect(await state.open()).toBe(MAIN_CHAT);
    expect(start).toHaveBeenCalledTimes(2);
    expect(state.activeId()).toBe(MAIN_CHAT);
    expect(state.list()).toEqual([
      { id: MAIN_CHAT, title: "Chat", running: false },
    ]);
  });

  it("delivers a question once after session setup, even with Chat already mounted", async () => {
    const state = new AgentChatsState(async () => {});
    const events: string[] = [];
    state.onDidChange(() =>
      events.push(state.takeInitialMessage(MAIN_CHAT) ?? ""),
    );
    await state.open("Question", () => events.push("attached"));
    expect(events).toEqual(["attached", "Question"]);
    expect(state.takeInitialMessage(MAIN_CHAT)).toBeUndefined();
  });

  it("protects an active request and prevents overlapping session changes", async () => {
    const state = new AgentChatsState(async () => {});
    state.setRunning(MAIN_CHAT, true);
    await expect(state.open()).rejects.toThrow("stop");
    state.setRunning(MAIN_CHAT, false);
    const first = state.open();
    await expect(state.open()).rejects.toThrow("stop");
    await first;
  });
});
