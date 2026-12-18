import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import type {
  Options,
  Query,
  SDKUserMessage,
} from "@anthropic-ai/claude-agent-sdk";
import type {
  AgentModel,
  AgentSessionSummary,
  ChatImage,
} from "@riocomposer/sdk";
import type {
  AgentToolDefinition,
  AgentToolResult,
} from "@riocomposer/sdk/host";
import { z } from "zod";
import type { SystemSection } from "../../../../../common/agentPrompts";
import type {
  AgentHarness,
  HarnessCapabilities,
  HarnessEvent,
  HarnessSessionInfo,
  NeutralContent,
  NeutralMessage,
  SessionRef,
} from "../AgentHarness";
import { sectionTag } from "../systemSections";
import {
  type ClaudeMessage,
  ClaudeStream,
  historyToNeutral,
  RIO_SERVER,
} from "./claudeEvents";

/** The parts of the Claude Agent SDK the harness uses; tests pass a fake. */
export type ClaudeSdk = Pick<
  typeof import("@anthropic-ai/claude-agent-sdk"),
  | "query"
  | "listSessions"
  | "getSessionMessages"
  | "createSdkMcpServer"
  | "tool"
>;

export type ClaudeCodeHarnessOptions = {
  /** Where Rio's Claude Code sessions are filed; kept apart from your own Claude Code sessions. */
  sessionsDir: string;
  /** Rio's system prompt; Claude Code's own is not used. */
  systemPrompt: string;
  model?: string;
  /** An Anthropic API key; without it, the local Claude Code login is used. */
  apiKey?: string;
  executable?: string;
  emit: (event: HarnessEvent) => void;
  log?: (line: string) => void;
  loadSdk?: () => Promise<ClaudeSdk>;
};

/** A message waiting for the current run to end. */
type Pending = { text: string; images?: ChatImage[] };

const PROVIDER = "anthropic";

/**
 * Runs Claude Code through the Claude Agent SDK (ADR 0031). Claude Code gets
 * Rio's tools and nothing else: no shell, no files, no web, no settings or
 * CLAUDE.md of the user's. Approval stays in Rio's command router.
 */
export class ClaudeCodeHarness implements AgentHarness {
  readonly id = "claude-code";
  readonly name = "Claude Code";
  readonly setupHint =
    "Install Claude Code and run `claude` once to log in, or set agent.claudeCode.apiKey in Settings to an Anthropic API key ($NAME).";
  readonly capabilities: HarnessCapabilities = { steer: true };

  private sdk: ClaudeSdk | undefined;
  private query: Query | undefined;
  private input: InputQueue | undefined;
  /** Set while a run is stopped on purpose (abort, steer), so its end is not reported as an error. */
  private interrupting = false;
  private stale = true;
  private sessionId: string = randomUUID();
  /** Whether Claude Code has stored the session, so it is resumed rather than created. */
  private stored = false;
  private model: string | undefined;
  private models: AgentModel[] | undefined;
  private tools: AgentToolDefinition[] = [];
  private sections: SystemSection[] = [];
  private running = false;
  private queue: Pending[] = [];
  private settle: (() => void) | undefined;

  constructor(private readonly options: ClaudeCodeHarnessOptions) {
    this.model = options.model;
    mkdirSync(options.sessionsDir, { recursive: true });
  }

  async start(ref: SessionRef = { kind: "recent" }): Promise<NeutralMessage[]> {
    const load = this.options.loadSdk ?? defaultLoadSdk;
    this.sdk = await load();
    return this.openSession(ref);
  }

  async openSession(ref: SessionRef): Promise<NeutralMessage[]> {
    const sdk = this.requireSdk();
    this.closeQuery();
    const recent =
      ref.kind === "recent"
        ? (
            await sdk.listSessions({ dir: this.options.sessionsDir, limit: 1 })
          )[0]
        : undefined;
    const id = ref.kind === "open" ? ref.path : recent?.sessionId;
    this.sessionId = id ?? randomUUID();
    this.stored = Boolean(id);
    if (!id) return [];
    const entries = await sdk.getSessionMessages(id, {
      dir: this.options.sessionsDir,
    });
    return historyToNeutral(entries);
  }

  async reloadModels(): Promise<NeutralMessage[]> {
    this.models = undefined;
    this.stale = true;
    return this.openSession({ kind: "open", path: this.sessionId });
  }

  async send(
    text: string,
    images: ChatImage[] | undefined,
    mode: "start" | "followUp" | "steer",
  ): Promise<void> {
    if (mode !== "start" && this.running) {
      if (mode === "steer") {
        this.queue.unshift({ text, images });
        await this.interrupt();
      } else {
        this.queue.push({ text, images });
      }
      return;
    }
    this.running = true;
    this.options.emit({ type: "run_start" });
    const done = new Promise<void>((resolve) => {
      this.settle = resolve;
    });
    try {
      await this.push({ text, images });
    } catch (error) {
      this.finishRun();
      throw error;
    }
    return done;
  }

  async abort(): Promise<void> {
    this.queue = [];
    if (this.running) await this.interrupt();
  }

  private async interrupt(): Promise<void> {
    this.interrupting = true;
    await this.query?.interrupt();
  }

  isRunning(): boolean {
    return this.running;
  }

  setSystemSections(sections: SystemSection[]): void {
    const changed = JSON.stringify(sections) !== JSON.stringify(this.sections);
    this.sections = sections;
    if (changed) this.stale = true;
  }

  async setTools(tools: AgentToolDefinition[]): Promise<void> {
    this.tools = tools;
    this.stale = true;
  }

  describe(): HarnessSessionInfo {
    const model = this.model ?? "default";
    const known = this.models?.find((m) => m.id === model);
    return {
      sessionId: this.sessionId,
      sessionFile: this.sessionId,
      model: known ?? {
        provider: PROVIDER,
        id: model,
        name: model === "default" ? "Claude Code's default" : model,
        backend: this.id,
      },
    };
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    const sessions = await this.requireSdk().listSessions({
      dir: this.options.sessionsDir,
    });
    return sessions
      .map((s) => ({
        id: s.sessionId,
        path: s.sessionId,
        name: s.customTitle ?? s.summary,
        firstMessage: s.firstPrompt ?? s.summary,
        modified: s.lastModified,
        messageCount: 0,
      }))
      .sort((a, b) => b.modified - a.modified);
  }

  async listModels(): Promise<AgentModel[]> {
    if (this.models) return this.models;
    const query = await this.ensureQuery();
    const models = await query.supportedModels();
    this.models = models.map((m) => ({
      provider: PROVIDER,
      id: m.value,
      name: m.displayName,
      backend: this.id,
    }));
    return this.models;
  }

  async setModel(_provider: string, id: string): Promise<void> {
    this.model = id;
    await this.query?.setModel(id);
  }

  dispose(): void {
    this.queue = [];
    this.closeQuery();
  }

  private async push(message: Pending): Promise<void> {
    await this.ensureQuery();
    const content: NeutralContent[] = [
      ...(message.images ?? []).map((image) => ({
        type: "image" as const,
        data: image.data,
        mimeType: image.mimeType,
      })),
      { type: "text", text: message.text },
    ];
    this.options.emit({
      type: "message_start",
      message: { role: "user", content, timestamp: Date.now() },
    });
    this.stored = true;
    this.input?.push({
      type: "user",
      parent_tool_use_id: null,
      message: {
        role: "user",
        content: [
          ...(message.images ?? []).map((image) => ({
            type: "image" as const,
            source: {
              type: "base64" as const,
              media_type: image.mimeType as "image/png",
              data: image.data,
            },
          })),
          { type: "text" as const, text: message.text },
        ],
      },
    });
  }

  /** The live Claude Code process for this session, started (again) when its tools or prompt changed. */
  private async ensureQuery(): Promise<Query> {
    if (this.query && !this.stale) return this.query;
    const sdk = this.requireSdk();
    this.dropQuery();
    const input = new InputQueue();
    const stream = new ClaudeStream();
    const server = sdk.createSdkMcpServer({
      name: RIO_SERVER,
      version: "1.0.0",
      tools: this.tools.map((tool) => this.toSdkTool(sdk, tool)),
    });
    const { apiKey, executable, log } = this.options;
    const options: Options = {
      cwd: this.options.sessionsDir,
      tools: [],
      mcpServers: { [RIO_SERVER]: server },
      allowedTools: this.tools.map((t) => `mcp__${RIO_SERVER}__${t.name}`),
      permissionMode: "dontAsk",
      settingSources: [],
      systemPrompt: this.systemPrompt(),
      includePartialMessages: true,
      ...(this.model ? { model: this.model } : {}),
      ...(this.stored
        ? { resume: this.sessionId }
        : { sessionId: this.sessionId as ReturnType<typeof randomUUID> }),
      ...(executable ? { pathToClaudeCodeExecutable: executable } : {}),
      ...(apiKey ? { env: { ...process.env, ANTHROPIC_API_KEY: apiKey } } : {}),
      stderr: (line) => log?.(line),
    };
    const query = sdk.query({ prompt: input, options });
    this.query = query;
    this.input = input;
    this.stale = false;
    void this.read(query, stream);
    return query;
  }

  private async read(query: Query, stream: ClaudeStream): Promise<void> {
    try {
      for await (const message of query) {
        if (query !== this.query) return;
        for (const event of stream.handle(message as ClaudeMessage)) {
          if (event.type === "run_settled") {
            this.interrupting = false;
            this.nextOrSettle();
            continue;
          }
          if (event.type === "notice" && this.interrupting) continue;
          this.options.emit(event);
        }
      }
    } catch (error) {
      if (query !== this.query) return;
      this.options.emit({
        type: "notice",
        message: `Claude Code stopped: ${error instanceof Error ? error.message : String(error)}`,
        level: "error",
      });
    }
    if (query === this.query) {
      this.query = undefined;
      this.stale = true;
      if (this.running) {
        this.queue = [];
        this.finishRun();
      }
    }
  }

  private nextOrSettle(): void {
    const next = this.queue.shift();
    if (next) {
      this.push(next).catch(() => this.finishRun());
      return;
    }
    this.finishRun();
  }

  private finishRun(): void {
    if (!this.running) return;
    this.running = false;
    this.options.emit({ type: "run_settled" });
    const settle = this.settle;
    this.settle = undefined;
    settle?.();
  }

  /** Ends the session's process and any run in it. */
  private closeQuery(): void {
    this.dropQuery();
    if (this.running) {
      this.queue = [];
      this.finishRun();
    }
  }

  /** Stops the process, e.g. to start it again with new tools; the run carries on in the new one. */
  private dropQuery(): void {
    const query = this.query;
    this.query = undefined;
    this.input?.close();
    this.input = undefined;
    this.stale = true;
    query?.close();
  }

  private systemPrompt(): string {
    return [
      this.options.systemPrompt,
      ...this.sections.map((s) => {
        const tag = sectionTag(s.id);
        return `<${tag}>\n${s.text}\n</${tag}>`;
      }),
    ].join("\n\n");
  }

  private toSdkTool(sdk: ClaudeSdk, tool: AgentToolDefinition) {
    return sdk.tool(
      tool.name,
      tool.description,
      jsonSchemaToShape(tool.parameters),
      async (args) => {
        try {
          const raw = await tool.execute(args, {
            signal: new AbortController().signal,
            update: () => {},
          });
          const result: AgentToolResult =
            typeof raw === "string" ? { text: raw } : raw;
          return {
            isError: result.isError,
            content: [
              { type: "text" as const, text: result.text },
              ...(result.images ?? []).map((image) => ({
                type: "image" as const,
                data: image.data,
                mimeType: image.mimeType,
              })),
            ],
          };
        } catch (error) {
          return {
            isError: true,
            content: [
              {
                type: "text" as const,
                text: error instanceof Error ? error.message : String(error),
              },
            ],
          };
        }
      },
    );
  }

  private requireSdk(): ClaudeSdk {
    if (!this.sdk) throw new Error("Claude Code is still starting");
    return this.sdk;
  }
}

const defaultLoadSdk = async (): Promise<ClaudeSdk> =>
  import("@anthropic-ai/claude-agent-sdk");

/** A tool's JSON Schema as the Zod shape the SDK's `tool()` takes. */
export const jsonSchemaToShape = (
  schema: unknown,
): Record<string, z.ZodType> => {
  const { properties = {}, required = [] } = (schema ?? {}) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  return Object.fromEntries(
    Object.entries(properties).map(([name, property]) => {
      const type = z.fromJSONSchema(property as never);
      return [name, required.includes(name) ? type : type.optional()];
    }),
  );
};

/** The messages Claude Code reads, written as the user sends them. */
class InputQueue implements AsyncIterable<SDKUserMessage> {
  private readonly items: SDKUserMessage[] = [];
  private wake: (() => void) | undefined;
  private closed = false;

  push(message: SDKUserMessage): void {
    this.items.push(message);
    this.wake?.();
  }

  close(): void {
    this.closed = true;
    this.wake?.();
  }

  async *[Symbol.asyncIterator](): AsyncIterator<SDKUserMessage> {
    while (true) {
      const next = this.items.shift();
      if (next) {
        yield next;
        continue;
      }
      if (this.closed) return;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
      });
      this.wake = undefined;
    }
  }
}
