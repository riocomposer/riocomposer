import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Options, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import { describe, expect, it, vi } from "vitest";
import type { HarnessEvent } from "../AgentHarness";
import { ClaudeCodeHarness, type ClaudeSdk } from "./ClaudeCodeHarness";
import type { ClaudeMessage } from "./claudeEvents";

type FakeTool = {
  name: string;
  handler: (
    args: unknown,
    extra: unknown,
  ) => Promise<{ content: unknown[]; isError?: boolean }>;
};

/** Claude Code, faked: answers every user message with `reply(text)`. */
const fakeSdk = (
  reply: (
    text: string,
  ) => Iterable<ClaudeMessage> | AsyncIterable<ClaudeMessage>,
) => {
  const runs: { options: Options; sent: string[] }[] = [];
  const tools: FakeTool[] = [];
  const sdk: ClaudeSdk = {
    tool: ((
      name: string,
      _d: string,
      _s: unknown,
      handler: FakeTool["handler"],
    ) => {
      const tool = { name, handler };
      tools.push(tool);
      return tool;
    }) as never,
    createSdkMcpServer: ((config: unknown) => config) as never,
    listSessions: (async () => []) as never,
    getSessionMessages: (async () => []) as never,
    query: (({
      prompt,
      options,
    }: {
      prompt: AsyncIterable<SDKUserMessage>;
      options: Options;
    }) => {
      const run = { options, sent: [] as string[] };
      runs.push(run);
      async function* messages() {
        for await (const message of prompt) {
          const content = message.message.content;
          const text = Array.isArray(content)
            ? content
                .flatMap((c) => (c.type === "text" ? [c.text] : []))
                .join("")
            : String(content);
          run.sent.push(text);
          yield* reply(text);
        }
      }
      const generator = messages();
      return Object.assign(generator, {
        interrupt: vi.fn(async () => undefined),
        setModel: vi.fn(async () => {}),
        supportedModels: async () => [
          { value: "default", displayName: "Default", description: "" },
          { value: "opus", displayName: "Opus", description: "" },
        ],
        close: vi.fn(),
      });
    }) as never,
  };
  return { sdk, runs, tools };
};

const answer = (text: string): ClaudeMessage[] => [
  {
    type: "assistant",
    session_id: "s",
    message: {
      id: `m-${text}`,
      role: "assistant",
      content: [{ type: "text", text: `re: ${text}` }],
    },
  },
  { type: "result", is_error: false },
];

const setup = (reply: Parameters<typeof fakeSdk>[0] = answer) => {
  const fake = fakeSdk(reply);
  const events: HarnessEvent[] = [];
  const harness = new ClaudeCodeHarness({
    sessionsDir: join(mkdtempSync(join(tmpdir(), "rio-cc-")), "sessions"),
    systemPrompt: "You are Rio's agent.",
    emit: (e) => events.push(e),
    loadSdk: async () => fake.sdk,
  });
  return { ...fake, events, harness };
};

const look: AgentToolDefinition = {
  name: "look",
  description: "Shows a frame.",
  parameters: {
    type: "object",
    properties: { t: { type: "number" } },
    required: [],
  },
  execute: async () => ({
    text: "Frame:",
    images: [{ data: "AAAA", mimeType: "image/png" }],
  }),
};

describe("ClaudeCodeHarness", () => {
  it("gives Claude Code Rio's tools and nothing else", async () => {
    const { harness, runs } = setup();
    await harness.start({ kind: "new" });
    await harness.setTools([look]);
    await harness.send("hi", undefined, "start");
    const { options } = runs[0] ?? expect.unreachable();
    expect(options).toMatchObject({
      tools: [],
      settingSources: [],
      permissionMode: "dontAsk",
      allowedTools: ["mcp__rio__look"],
      systemPrompt: "You are Rio's agent.",
      includePartialMessages: true,
    });
    expect(options.sessionId).toBe(harness.describe().sessionId);
    expect(options.resume).toBeUndefined();
  });

  it("never offers the default alias, and runs the best model listed", async () => {
    const { harness, runs } = setup();
    await harness.start({ kind: "new" });
    expect((await harness.listModels()).map((m) => m.id)).toEqual(["opus"]);
    expect(harness.describe().model?.name).toBe("Opus");
    await harness.send("hi", undefined, "start");
    expect(runs[0]?.options.model).toBeUndefined();
  });

  it("resolves a run when Claude Code finishes, after showing the user's message", async () => {
    const { harness, events } = setup();
    await harness.start({ kind: "new" });
    await harness.send("hi", undefined, "start");
    expect(harness.isRunning()).toBe(false);
    expect(events.map((e) => e.type)).toEqual([
      "run_start",
      "message_start",
      "message_start",
      "run_settled",
    ]);
    expect(events[1]).toMatchObject({
      message: { role: "user", content: [{ type: "text", text: "hi" }] },
    });
  });

  it("sends follow-ups after the run they wait for, in one run", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => {
      release = r;
    });
    const { harness, runs, events } = setup((text) =>
      text === "first"
        ? (async function* () {
            await gate;
            yield* answer(text);
          })()
        : answer(text),
    );
    await harness.start({ kind: "new" });
    const first = harness.send("first", undefined, "start");
    await harness.send("second", undefined, "followUp");
    release();
    await first;
    expect(runs[0]?.sent).toEqual(["first", "second"]);
    expect(events.filter((e) => e.type === "run_settled")).toHaveLength(1);
  });

  it("serves a tool's pictures to Claude Code", async () => {
    const { harness, tools } = setup();
    await harness.start({ kind: "new" });
    await harness.setTools([look]);
    await harness.send("hi", undefined, "start");
    const result = await (tools[0] ?? expect.unreachable()).handler({}, {});
    expect(result.content).toEqual([
      { type: "text", text: "Frame:" },
      { type: "image", data: "AAAA", mimeType: "image/png" },
    ]);
  });

  it("resumes the session once it has messages, when its tools change", async () => {
    const { harness, runs } = setup();
    await harness.start({ kind: "new" });
    await harness.send("hi", undefined, "start");
    await harness.setTools([look]);
    await harness.send("again", undefined, "start");
    expect(runs).toHaveLength(2);
    expect(runs[1]?.options.resume).toBe(harness.describe().sessionId);
  });

  it("lists Claude Code's models and remembers the one picked", async () => {
    const { harness } = setup();
    await harness.start({ kind: "new" });
    expect(await harness.listModels()).toEqual([
      {
        provider: "anthropic",
        id: "opus",
        name: "Opus",
        backend: "claude-code",
      },
    ]);
    await harness.setModel("anthropic", "opus");
    expect(harness.describe().model?.id).toBe("opus");
  });
});
