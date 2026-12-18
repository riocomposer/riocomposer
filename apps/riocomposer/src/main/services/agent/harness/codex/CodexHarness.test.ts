import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import { describe, expect, it } from "vitest";
import type { HarnessEvent } from "../AgentHarness";
import { CodexHarness, type CodexSdk } from "./CodexHarness";
import type { CodexEvent } from "./codexEvents";

type Run = {
  options: Record<string, unknown>;
  thread?: string;
  input: unknown;
  threadOptions?: Record<string, unknown>;
};

/** Codex, faked: every turn answers `re: <text>` on thread "th1". */
const fakeCodex = (
  answer = (text: string): CodexEvent[] => [
    { type: "thread.started", thread_id: "th1" },
    {
      type: "item.completed",
      item: { id: `a-${text}`, type: "agent_message", text: `re: ${text}` },
    },
    { type: "turn.completed" },
  ],
) => {
  const runs: Run[] = [];
  const sdk: CodexSdk = {
    Codex: class {
      constructor(private readonly options: Record<string, unknown>) {}
      startThread(threadOptions?: Record<string, unknown>) {
        return this.thread(undefined, threadOptions);
      }
      resumeThread(id: string, threadOptions?: Record<string, unknown>) {
        return this.thread(id, threadOptions);
      }
      thread(id: string | undefined, threadOptions?: Record<string, unknown>) {
        return {
          runStreamed: async (input: unknown) => {
            runs.push({
              options: this.options,
              thread: id,
              input,
              threadOptions,
            });
            const text = Array.isArray(input)
              ? (input[0] as { text: string }).text
              : String(input);
            return {
              events: (async function* () {
                yield* answer(text);
              })(),
            };
          },
        };
      }
    } as never,
  };
  return { sdk, runs };
};

const setup = (configToml?: string) => {
  const dir = mkdtempSync(join(tmpdir(), "rio-codex-"));
  const codexConfigFile = join(dir, "config.toml");
  if (configToml) writeFileSync(codexConfigFile, configToml);
  const fake = fakeCodex();
  const events: HarnessEvent[] = [];
  const served: { tools: string[] }[] = [];
  const make = () =>
    new CodexHarness({
      threadsDir: join(dir, "codex"),
      systemPrompt: "You are Rio's agent.",
      codexConfigFile,
      emit: (e) => events.push(e),
      loadSdk: async () => fake.sdk,
      serveTools: async (createServer) => {
        const server = createServer() as unknown as {
          _registeredTools: Record<string, unknown>;
        };
        served.push({ tools: Object.keys(server._registeredTools) });
        return {
          url: "http://127.0.0.1:1/mcp",
          token: "secret",
          stop: async () => {},
        };
      },
    });
  return { ...fake, events, served, make, harness: make() };
};

const look: AgentToolDefinition = {
  name: "look",
  description: "Shows a frame.",
  parameters: { type: "object", properties: { t: { type: "number" } } },
  execute: async () => "Frame",
};

describe("CodexHarness", () => {
  it("gives Codex Rio's tools over a private endpoint, read-only, with the user's MCP servers off", async () => {
    const { harness, runs, served } = setup(
      '[mcp_servers.rea]\ncommand = "npx"\n[mcp_servers."docs"]\nurl = "x"\n',
    );
    await harness.start({ kind: "new" });
    await harness.setTools([look]);
    await harness.send("hi", undefined, "start");
    expect(served).toEqual([{ tools: ["look"] }]);
    const options = runs[0]?.options as {
      env: Record<string, string>;
      config: Record<string, unknown>;
    };
    expect(options.env.RIO_AGENT_MCP_TOKEN).toBe("secret");
    expect(options.config).toMatchObject({
      mcp_servers: {
        rea: { enabled: false },
        docs: { enabled: false },
        rio: {
          url: "http://127.0.0.1:1/mcp",
          bearer_token_env_var: "RIO_AGENT_MCP_TOKEN",
          default_tools_approval_mode: "approve",
        },
      },
    });
    expect(String(options.config.developer_instructions)).toContain(
      "You are Rio's agent.",
    );
  });

  it("runs a turn and settles, showing the user's message first", async () => {
    const { harness, events } = setup();
    await harness.start({ kind: "new" });
    await harness.send("hi", undefined, "start");
    expect(events.map((e) => e.type)).toEqual([
      "run_start",
      "message_start",
      "message_start",
      "run_settled",
    ]);
    expect(harness.isRunning()).toBe(false);
    expect(harness.describe().sessionId).toBe("th1");
  });

  it("resumes the thread and remembers the conversation across restarts", async () => {
    const { harness, runs, make } = setup();
    await harness.start({ kind: "new" });
    await harness.send("one", undefined, "start");
    await harness.send("two", undefined, "start");
    expect(runs.map((r) => r.thread)).toEqual([undefined, "th1"]);

    const again = make();
    const history = await again.start();
    expect(
      history.map((m) => (m.role === "toolResult" ? "tool" : m.content[0])),
    ).toEqual([
      { type: "text", text: "one" },
      { type: "text", text: "re: one" },
      { type: "text", text: "two" },
      { type: "text", text: "re: two" },
    ]);
    expect((await again.listSessions())[0]).toMatchObject({
      id: "th1",
      firstMessage: "one",
    });
  });

  it("says how to log in, since Codex logs in on its own", async () => {
    const { harness } = setup();
    await expect(harness.connect()).rejects.toThrow("codex login");
  });

  it("shows a failed turn as an error in the chat, with how to log in", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rio-codex-"));
    const events: HarnessEvent[] = [];
    const fake = fakeCodex(() => [
      { type: "thread.started", thread_id: "th9" },
      {
        type: "turn.failed",
        error: {
          message:
            "Your access token could not be refreshed. Please log out and sign in again.",
        },
      },
    ]);
    const harness = new CodexHarness({
      threadsDir: join(dir, "codex"),
      systemPrompt: "x",
      codexConfigFile: join(dir, "none.toml"),
      emit: (e) => events.push(e),
      loadSdk: async () => fake.sdk,
      serveTools: async () => ({ url: "u", token: "t", stop: async () => {} }),
    });
    await harness.start({ kind: "new" });
    await harness.send("hi", undefined, "start");
    const failure = events.find(
      (e) => e.type === "message_start" && e.message.role === "assistant",
    );
    expect(failure).toMatchObject({
      message: { error: expect.stringContaining("codex login") },
    });
    expect(harness.isRunning()).toBe(false);
  });

  it("runs the best model this login lists, not Codex's stale configured default", async () => {
    const dir = mkdtempSync(join(tmpdir(), "rio-codex-"));
    const fake = fakeCodex(() => [
      { type: "thread.started", thread_id: "th5" },
      { type: "turn.completed", usage: {} },
    ]);
    const harness = new CodexHarness({
      threadsDir: join(dir, "codex"),
      systemPrompt: "x",
      model: "gpt-5.1-codex",
      codexConfigFile: join(dir, "none.toml"),
      emit: () => {},
      loadSdk: async () => fake.sdk,
      loadCatalog: async () => [
        { id: "gpt-6.3-astra", name: "GPT-6.3-Astra" },
        { id: "gpt-6.2-sol", name: "GPT-6.2-Sol" },
      ],
      serveTools: async () => ({ url: "u", token: "t", stop: async () => {} }),
    });
    await harness.start({ kind: "new" });
    expect((await harness.listModels()).map((m) => m.id)).toEqual([
      "gpt-6.3-astra",
      "gpt-6.2-sol",
    ]);
    expect(harness.describe().model?.name).toBe("GPT-6.3-Astra");
    await harness.send("hi", undefined, "start");
    expect(fake.runs[0]?.threadOptions?.model).toBe("gpt-6.3-astra");
    await harness.setModel("openai", "gpt-6.2-sol");
    expect(harness.describe().model?.id).toBe("gpt-6.2-sol");
  });
});
