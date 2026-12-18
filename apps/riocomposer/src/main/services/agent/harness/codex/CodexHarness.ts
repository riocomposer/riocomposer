import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
  AgentModel,
  AgentSessionSummary,
  ChatImage,
} from "@riocomposer/sdk";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import type { SystemSection } from "../../../../../common/agentPrompts";
import { McpEndpoint } from "../../../mcp/McpEndpoint";
import type {
  AgentHarness,
  HarnessCapabilities,
  HarnessEvent,
  HarnessSessionInfo,
  NeutralContent,
  NeutralMessage,
  SessionRef,
} from "../AgentHarness";
import { jsonSchemaToShape, runAgentTool } from "../agentTools";
import { bundledCodex } from "../backendStatus";
import { sectionTag } from "../systemSections";
import { type CodexEvent, CodexTurn } from "./codexEvents";

/** The parts of the Codex SDK the harness uses; tests pass a fake. */
export type CodexSdk = {
  Codex: new (
    options: ConstructorParameters<typeof import("@openai/codex-sdk").Codex>[0],
  ) => {
    startThread(options: object): CodexThread;
    resumeThread(id: string, options: object): CodexThread;
  };
};

type CodexThread = {
  runStreamed(
    input:
      | string
      | (
          | { type: "text"; text: string }
          | { type: "local_image"; path: string }
        )[],
    options?: { signal?: AbortSignal },
  ): Promise<{ events: AsyncIterable<unknown> }>;
};

export type CodexHarnessOptions = {
  /** Rio's record of its Codex conversations. */
  threadsDir: string;
  systemPrompt: string;
  model?: string;
  executable?: string;
  /** Codex's own config, whose MCP servers are switched off for Rio's agent. */
  codexConfigFile?: string;
  emit: (event: HarnessEvent) => void;
  log?: (line: string) => void;
  loadSdk?: () => Promise<CodexSdk>;
  /** The models this Codex login can use, best first; tests replace it. */
  loadCatalog?: (executable?: string) => Promise<CodexModel[]>;
  /** Serves the tools to Codex; tests replace it. */
  serveTools?: (
    createServer: () => McpServer,
  ) => Promise<{ url: string; token: string; stop(): Promise<void> }>;
};

export type CodexModel = { id: string; name: string };

/** What `codex debug models` lists for the login, without the hidden ones. */
export const codexCatalog = (executable?: string): Promise<CodexModel[]> =>
  new Promise((resolve) => {
    execFile(
      executable ?? bundledCodex() ?? "codex",
      ["debug", "models"],
      { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout) => {
        if (error) return resolve([]);
        try {
          const parsed = JSON.parse(String(stdout)) as {
            models?: {
              slug: string;
              display_name?: string;
              visibility?: string;
              priority?: number;
            }[];
          };
          resolve(
            (parsed.models ?? [])
              .filter((m) => m.visibility === "list")
              .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
              .map((m) => ({ id: m.slug, name: m.display_name ?? m.slug })),
          );
        } catch {
          resolve([]);
        }
      },
    );
  });

type ThreadRecord = {
  id: string;
  firstMessage: string;
  modified: number;
};

const SERVER = "rio";
const TOKEN_ENV = "RIO_AGENT_MCP_TOKEN";
const DEFAULT_MODEL = "default";
const FALLBACK_NAME = "Codex's default";

type Pending = { text: string; images?: ChatImage[] };

/**
 * Runs Codex through the Codex SDK (ADR 0031): one `codex exec` per turn,
 * resumed by thread id. Codex reaches Rio's tools over a private MCP endpoint
 * on 127.0.0.1 that only it has the token for; its sandbox is read-only, its
 * own MCP servers and web search are off. Approval stays in Rio's router.
 */
export class CodexHarness implements AgentHarness {
  readonly id = "codex";
  readonly name = "Codex";
  readonly setupHint =
    "Log in to Codex: run `codex login` in a terminal (Rio's bundled Codex reads the same login).";
  readonly capabilities: HarnessCapabilities = { steer: true };

  private sdk: CodexSdk | undefined;
  private threadId: string | undefined;
  private history: NeutralMessage[] = [];
  private tools: AgentToolDefinition[] = [];
  private sections: SystemSection[] = [];
  private model: string | undefined;
  private endpoint:
    | { url: string; token: string; stop(): Promise<void> }
    | undefined;
  private running = false;
  private queue: Pending[] = [];
  private turn: AbortController | undefined;

  constructor(private readonly options: CodexHarnessOptions) {
    this.model = options.model;
    mkdirSync(join(options.threadsDir, "work"), { recursive: true });
  }

  async start(ref: SessionRef = { kind: "recent" }): Promise<NeutralMessage[]> {
    const load = this.options.loadSdk ?? defaultLoadSdk;
    this.sdk = await load();
    await this.loadCatalog();
    return this.openSession(ref);
  }

  private catalog: CodexModel[] = [];

  private async loadCatalog(): Promise<void> {
    if (this.catalog.length > 0) return;
    const load = this.options.loadCatalog ?? codexCatalog;
    this.catalog = await load(this.options.executable).catch(() => []);
  }

  /** The model to run: the one picked if this login lists it, else the best one listed, else Codex's own choice. */
  private effectiveModel(): string | undefined {
    if (this.model && this.catalog.some((m) => m.id === this.model)) {
      return this.model;
    }
    return this.catalog[0]?.id ?? this.model;
  }

  async openSession(ref: SessionRef): Promise<NeutralMessage[]> {
    if (this.running) await this.abort();
    const id =
      ref.kind === "open"
        ? ref.path
        : ref.kind === "recent"
          ? this.readIndex()[0]?.id
          : undefined;
    this.threadId = id;
    this.history = id ? this.readHistory(id) : [];
    return this.history;
  }

  async reloadModels(): Promise<NeutralMessage[]> {
    return this.history;
  }

  async send(
    text: string,
    images: ChatImage[] | undefined,
    mode: "start" | "followUp" | "steer",
  ): Promise<void> {
    if (mode !== "start" && this.running) {
      if (mode === "steer") {
        this.queue.unshift({ text, images });
        this.turn?.abort();
      } else {
        this.queue.push({ text, images });
      }
      return;
    }
    this.running = true;
    this.options.emit({ type: "run_start" });
    try {
      let next: Pending | undefined = { text, images };
      while (next) {
        await this.runTurn(next);
        next = this.queue.shift();
      }
    } finally {
      this.running = false;
      this.options.emit({ type: "run_settled" });
    }
  }

  async abort(): Promise<void> {
    this.queue = [];
    this.turn?.abort();
  }

  isRunning(): boolean {
    return this.running;
  }

  setSystemSections(sections: SystemSection[]): void {
    this.sections = sections;
  }

  async setTools(tools: AgentToolDefinition[]): Promise<void> {
    this.tools = tools;
  }

  describe(): HarnessSessionInfo {
    const id = this.effectiveModel() ?? DEFAULT_MODEL;
    return {
      sessionId: this.threadId,
      sessionFile: this.threadId,
      model: this.modelInfo(id),
    };
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    return this.readIndex().map((t) => ({
      id: t.id,
      path: t.id,
      firstMessage: t.firstMessage,
      modified: t.modified,
      messageCount: 0,
    }));
  }

  async listModels(): Promise<AgentModel[]> {
    await this.loadCatalog();
    if (this.catalog.length === 0) return [this.modelInfo(DEFAULT_MODEL)];
    return this.catalog.map((m) => this.modelInfo(m.id));
  }

  async setModel(_provider: string, id: string): Promise<void> {
    this.model = id === DEFAULT_MODEL ? undefined : id;
  }

  /** Codex logs in on its own; this says how. */
  async connect(): Promise<void> {
    throw new Error(this.setupHint);
  }

  dispose(): void {
    this.queue = [];
    this.turn?.abort();
    void this.endpoint?.stop();
    this.endpoint = undefined;
  }

  private modelInfo(id: string): AgentModel {
    return {
      provider: "openai",
      id,
      name:
        this.catalog.find((m) => m.id === id)?.name ??
        (id === DEFAULT_MODEL ? FALLBACK_NAME : id),
      backend: this.id,
    };
  }

  private async runTurn(message: Pending): Promise<void> {
    const sdk = this.sdk;
    if (!sdk) throw new Error("Codex is still starting");
    const user: NeutralMessage = {
      role: "user",
      content: [
        ...(message.images ?? []).map(
          (image): NeutralContent => ({ type: "image", ...image }),
        ),
        { type: "text", text: message.text },
      ],
      timestamp: Date.now(),
    };
    this.options.emit({ type: "message_start", message: user });

    const turn = new CodexTurn();
    const controller = new AbortController();
    this.turn = controller;
    try {
      const endpoint = await this.ensureEndpoint();
      const codex = new sdk.Codex({
        ...(this.options.executable
          ? { codexPathOverride: this.options.executable }
          : {}),
        env: { ...stringEnv(process.env), [TOKEN_ENV]: endpoint.token },
        config: {
          developer_instructions: this.instructions(),
          mcp_servers: {
            ...this.disabledUserServers(),
            [SERVER]: {
              url: endpoint.url,
              bearer_token_env_var: TOKEN_ENV,
              default_tools_approval_mode: "approve",
            },
          },
        },
      });
      const threadOptions = {
        workingDirectory: join(this.options.threadsDir, "work"),
        skipGitRepoCheck: true,
        sandboxMode: "read-only",
        approvalPolicy: "never",
        webSearchMode: "disabled",
        ...(this.effectiveModel() ? { model: this.effectiveModel() } : {}),
      };
      const thread = this.threadId
        ? codex.resumeThread(this.threadId, threadOptions)
        : codex.startThread(threadOptions);

      const { events } = await thread.runStreamed(
        [
          { type: "text", text: message.text },
          ...this.saveImages(message.images).map((path) => ({
            type: "local_image" as const,
            path,
          })),
        ],
        { signal: controller.signal },
      );
      for await (const event of events) {
        for (const out of turn.handle(event as CodexEvent)) {
          this.options.emit(out);
        }
      }
    } catch (error) {
      if (!controller.signal.aborted && !turn.error) {
        turn.error = `Codex stopped: ${error instanceof Error ? error.message : String(error)}`;
      }
    } finally {
      this.turn = undefined;
    }
    if (turn.error && !controller.signal.aborted) {
      const failure: NeutralMessage = {
        role: "assistant",
        content: [],
        timestamp: Date.now(),
        error: `${turn.error}${/sign in|log in|token/i.test(turn.error) ? ` ${this.setupHint}` : ""}`,
      };
      this.options.emit({ type: "message_start", message: failure });
      turn.history.push(failure);
    }
    this.threadId = turn.threadId ?? this.threadId;
    this.remember([user, ...turn.history]);
  }

  /** A private MCP endpoint with exactly the tools the chat has. */
  private async ensureEndpoint() {
    if (this.endpoint) return this.endpoint;
    const serve = this.options.serveTools ?? serveTools;
    this.endpoint = await serve(() => this.mcpServer());
    return this.endpoint;
  }

  private mcpServer(): McpServer {
    const server = new McpServer({ name: SERVER, version: "1.0.0" });
    for (const tool of this.tools) {
      server.registerTool(
        tool.name,
        {
          description: tool.description,
          inputSchema: jsonSchemaToShape(tool.parameters),
        },
        (args) => runAgentTool(tool, args),
      );
    }
    return server;
  }

  private instructions(): string {
    return [
      this.options.systemPrompt,
      "You work only through Rio's tools (the rio MCP server). Use Rio's workspace tools for file edits. Do not run shell commands.",
      ...this.sections.map((s) => {
        const tag = sectionTag(s.id);
        return `<${tag}>\n${s.text}\n</${tag}>`;
      }),
    ].join("\n\n");
  }

  /** The user's own Codex MCP servers, switched off: Rio's agent has Rio's tools only. */
  private disabledUserServers(): Record<string, { enabled: false }> {
    const file =
      this.options.codexConfigFile ??
      join(process.env.CODEX_HOME ?? join(homedir(), ".codex"), "config.toml");
    if (!existsSync(file)) return {};
    const names = [
      ...readFileSync(file, "utf8").matchAll(
        /^\s*\[mcp_servers\.("?)([^\]."]+)\1\]/gm,
      ),
    ].map((m) => m[2] as string);
    return Object.fromEntries(
      names
        .filter((name) => name !== SERVER)
        .map((name) => [name, { enabled: false as const }]),
    );
  }

  private saveImages(images: ChatImage[] | undefined): string[] {
    if (!images?.length) return [];
    const dir = join(this.options.threadsDir, "images");
    mkdirSync(dir, { recursive: true });
    return images.map((image) => {
      const ext = image.mimeType.split("/")[1] ?? "png";
      const path = join(dir, `${randomBytes(8).toString("hex")}.${ext}`);
      writeFileSync(path, Buffer.from(image.data, "base64"));
      return path;
    });
  }

  private remember(messages: NeutralMessage[]): void {
    const id = this.threadId;
    if (!id) return;
    this.history.push(...messages);
    writeFileSync(
      join(this.options.threadsDir, `${id}.json`),
      JSON.stringify(this.history),
    );
    const index = this.readIndex().filter((t) => t.id !== id);
    const first = this.history.find((m) => m.role === "user");
    const firstText =
      first && first.role === "user"
        ? first.content
            .flatMap((c) => (c.type === "text" ? [c.text] : []))
            .join(" ")
        : "";
    index.unshift({ id, firstMessage: firstText, modified: Date.now() });
    writeFileSync(
      join(this.options.threadsDir, "index.json"),
      JSON.stringify(index),
    );
  }

  private readIndex(): ThreadRecord[] {
    return (
      readJson<ThreadRecord[]>(join(this.options.threadsDir, "index.json")) ??
      []
    );
  }

  private readHistory(id: string): NeutralMessage[] {
    return (
      readJson<NeutralMessage[]>(join(this.options.threadsDir, `${id}.json`)) ??
      []
    );
  }
}

const readJson = <T>(path: string): T | undefined => {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return undefined;
  }
};

const stringEnv = (env: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (e): e is [string, string] => e[1] !== undefined,
    ),
  );

const defaultLoadSdk = async (): Promise<CodexSdk> =>
  (await import("@openai/codex-sdk")) as unknown as CodexSdk;

const serveTools = async (createServer: () => McpServer) => {
  const endpoint = new McpEndpoint({
    version: "1.0.0",
    createServer,
  });
  const { url, token } = await endpoint.start();
  return { url, token, stop: () => endpoint.stop() };
};
