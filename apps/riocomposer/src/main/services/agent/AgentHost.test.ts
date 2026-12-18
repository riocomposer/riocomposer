import type { AgentEvent, ChatMessage } from "@riocomposer/sdk";
import { describe, expect, it, vi } from "vitest";
import { AgentHost } from "./AgentHost";
import type {
  AgentHarness,
  HarnessEvent,
  NeutralMessage,
} from "./harness/AgentHarness";

const createFakeHarness = (history: NeutralMessage[] = []) => {
  let running = false;
  const harness = {
    id: "fake",
    name: "Fake",
    setupHint: "Set it up.",
    capabilities: { steer: true },
    start: vi.fn(async () => history),
    openSession: vi.fn(async () => []),
    send: vi.fn(async () => undefined),
    abort: vi.fn(async () => undefined),
    isRunning: () => running,
    setTools: vi.fn(async () => undefined),
    describe: () => ({
      sessionId: "s1",
      model: { provider: "p", id: "m", name: "M" },
    }),
    listSessions: vi.fn(async () => []),
    listModels: vi.fn(async () => []),
    setModel: vi.fn(async () => undefined),
    connect: vi.fn(async () => undefined),
    setSystemSections: vi.fn(),
    reloadModels: vi.fn(async () => history),
    dispose: vi.fn(),
  } satisfies AgentHarness;
  return {
    harness,
    setRunning: (value: boolean) => {
      running = value;
    },
  };
};

const createHost = (history?: NeutralMessage[]) => {
  const fake = createFakeHarness(history);
  const events: AgentEvent[] = [];
  let emit: (event: HarnessEvent) => void = () => {};
  const host = new AgentHost({
    cwd: "/work",
    createHarness: (e) => {
      emit = e;
      return fake.harness;
    },
    onEvent: (event) => events.push(event),
  });
  return { host, events, emit: (e: HarnessEvent) => emit(e), ...fake };
};

const tool = (name: string) => ({
  name,
  description: name,
  parameters: { type: "object" },
  execute: () => "ok",
});

describe("AgentHost", () => {
  it("projects the harness history and events into chat messages", async () => {
    const { host, emit } = createHost([
      {
        role: "assistant",
        content: [{ type: "toolCall", id: "t1", name: "read", arguments: {} }],
      },
      { role: "toolResult", toolCallId: "t1", output: "file body" },
    ]);
    await host.start();

    expect(host.getState()).toMatchObject({
      status: "idle",
      sessionId: "s1",
      model: { id: "m" },
    });
    expect(host.getMessages()[0]?.parts[0]).toMatchObject({
      type: "toolCall",
      status: "done",
      output: "file body",
    });

    emit({ type: "run_start" });
    emit({
      type: "message_start",
      message: { role: "assistant", content: [{ type: "text", text: "Hi" }] },
    });
    emit({
      type: "message_update",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "Hi there" }],
      },
    });
    expect(host.getState().status).toBe("running");
    expect(host.getMessages().at(-1)).toMatchObject<Partial<ChatMessage>>({
      role: "assistant",
      parts: [{ type: "text", text: "Hi there" }],
    });
  });

  it("queues prompts as follow-ups while a run is active", async () => {
    const { host, harness, setRunning } = createHost();
    await host.start();

    await host.prompt("first");
    expect(harness.send).toHaveBeenLastCalledWith("first", undefined, "start");

    setRunning(true);
    await host.prompt("second");
    expect(harness.send).toHaveBeenLastCalledWith(
      "second",
      undefined,
      "followUp",
    );
  });

  it("applies tool changes only once the harness is idle", async () => {
    const { host, harness, emit, setRunning } = createHost();
    await host.start();
    setRunning(true);

    host.registerTool("ext", tool("one"));
    expect(harness.setTools).not.toHaveBeenCalled();

    setRunning(false);
    emit({ type: "run_settled" });
    await vi.waitFor(() =>
      expect(harness.setTools).toHaveBeenCalledWith([
        expect.objectContaining({ name: "one" }),
      ]),
    );
  });

  it("reports the startup error when the agent is not ready", async () => {
    const { host, harness } = createHost();
    harness.start.mockRejectedValueOnce(new Error("no runtime"));
    await host.start();

    expect(host.getState()).toMatchObject({
      status: "error",
      error: "no runtime",
    });
    await expect(host.prompt("hi")).rejects.toThrow("no runtime");
  });
});
