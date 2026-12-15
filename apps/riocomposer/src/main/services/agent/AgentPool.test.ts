import { describe, expect, it, vi } from "vitest";
import type { AgentHost } from "./AgentHost";
import { AgentPool } from "./AgentPool";

const make = () => {
  const hosts = new Map<string, ReturnType<typeof fakeHost>>();
  const fakeHost = () => ({
    start: vi.fn(async () => {}),
    registerTool: vi.fn(() => ({ dispose: vi.fn() })),
    abort: vi.fn(async () => {}),
    dispose: vi.fn(),
  });
  const pool = new AgentPool({
    createHost: (chatId) => {
      const host = fakeHost();
      hosts.set(chatId, host);
      return host as unknown as AgentHost;
    },
  });
  return { pool, hosts };
};

const tool = { name: "t", description: "t", parameters: {}, execute: () => "" };

describe("AgentPool", () => {
  it("starts a chat once, fresh or resuming", async () => {
    const { pool, hosts } = make();
    await pool.open("main");
    await pool.open("main");
    await pool.open("b", { fresh: true });
    expect(hosts.get("main")?.start).toHaveBeenCalledWith(undefined);
    expect(hosts.get("b")?.start).toHaveBeenCalledWith({ kind: "new" });
    expect(hosts.size).toBe(2);
  });

  it("gives a tool to chats opened before and after it was registered", async () => {
    const { pool, hosts } = make();
    await pool.open("a");
    pool.registerTool("x", tool);
    await pool.open("b");
    expect(hosts.get("a")?.registerTool).toHaveBeenCalledWith("x", tool);
    expect(hosts.get("b")?.registerTool).toHaveBeenCalledWith("x", tool);
  });

  it("ends a closed chat and refuses to talk to it", async () => {
    const { pool, hosts } = make();
    await pool.open("a");
    pool.close("a");
    expect(hosts.get("a")?.dispose).toHaveBeenCalled();
    expect(() => pool.get("a")).toThrow("no chat a");
  });
});
