import { describe, expect, it, vi } from "vitest";
import { MAIN_CHAT } from "../../common/agentChats";
import { AgentChatsState } from "./AgentChatsState";

const make = () => {
  const host = { open: vi.fn(), close: vi.fn() };
  return { host, state: new AgentChatsState(host) };
};

describe("AgentChatsState", () => {
  it("starts with the main chat", () => {
    const { state } = make();
    expect(state.list().map((t) => t.id)).toEqual([MAIN_CHAT]);
    expect(state.activeId()).toBe(MAIN_CHAT);
  });

  it("opens each new chat fresh and shows it", () => {
    const { state, host } = make();
    const id = state.open("Q-0008");
    expect(host.open).toHaveBeenCalledWith(id, { fresh: true });
    expect(state.activeId()).toBe(id);
    expect(state.list().map((t) => t.title)).toEqual(["Chat", "Q-0008"]);
    expect(state.open()).not.toBe(id);
  });

  it("closes a chat, moves to a neighbour, and keeps the last one", () => {
    const { state, host } = make();
    const a = state.open();
    const b = state.open();
    state.close(b);
    expect(host.close).toHaveBeenCalledWith(b);
    expect(state.activeId()).toBe(a);
    state.close(a);
    state.close(MAIN_CHAT);
    expect(state.list().map((t) => t.id)).toEqual([MAIN_CHAT]);
    expect(host.close).toHaveBeenCalledTimes(2);
  });

  it("tracks which chats are working", () => {
    const { state } = make();
    state.setRunning(MAIN_CHAT, true);
    expect(state.list()[0]?.running).toBe(true);
  });
});
