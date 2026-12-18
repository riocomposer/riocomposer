import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Provider } from "@earendil-works/pi-ai";
import {
  type AgentSession,
  createAgentSession,
  DefaultResourceLoader,
  type ExtensionFactory,
  ModelRuntime,
  SessionManager,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import type {
  AgentModel,
  AgentSessionSummary,
  ChatImage,
} from "@riocomposer/sdk";
import type {
  AgentToolDefinition,
  AgentToolResult,
} from "@riocomposer/sdk/host";
import type { SystemSection } from "../../../../../common/agentPrompts";
import { ENDPOINT_TOKEN_ENV, type ModelAccess } from "../../ModelAccess";
import {
  type AgentDialogs,
  type AgentHarness,
  type HarnessCapabilities,
  type HarnessEvent,
  HarnessNotReadyError,
  type HarnessSessionInfo,
  type NeutralMessage,
  type SessionRef,
} from "../AgentHarness";
import { SECTION_PREFIX, sectionTag } from "../systemSections";
import { type PiMessage, toHarnessEvent, toNeutralMessage } from "./piEvents";

/** The provider Riocomposer's own `agent.endpoint` overrides. */
const ENDPOINT_PROVIDER = "anthropic";

export type PiHarnessOptions = {
  agentDir: string;
  cwd: string;
  /** Extra text appended to pi's system prompt (Riocomposer-specific guidance). */
  appendSystemPrompt: string;
  model?: { provider: string; id: string };
  modelAccess: ModelAccess;
  dialogs: AgentDialogs;
  emit: (event: HarnessEvent) => void;
  /** Why a built-in tool call may not run, or undefined to let it. Asked before each call. */
  guardToolCall?: (
    toolName: string,
    input: Record<string, unknown>,
  ) => string | undefined;
};

/**
 * Runs the pi agent in-process. Tools contributed by Riocomposer are bridged into
 * pi through one inline pi extension that is re-run whenever they change.
 */
export class PiHarness implements AgentHarness {
  readonly id = "pi";
  readonly name = "pi";
  readonly setupHint =
    "Log in to a provider with pi, set a provider key such as OPENROUTER_API_KEY in your environment, or set an Anthropic-compatible endpoint under agent.endpoint in Settings.";
  readonly capabilities: HarnessCapabilities = { steer: true };

  private session: AgentSession | undefined;
  private modelRuntime: ModelRuntime | undefined;
  private settingsManager: SettingsManager | undefined;
  private resourceLoader: DefaultResourceLoader | undefined;
  private unsubscribe: (() => void) | undefined;
  private tools: AgentToolDefinition[] = [];
  private sections: SystemSection[] = [];

  constructor(private readonly options: PiHarnessOptions) {
    mkdirSync(options.agentDir, { recursive: true });
  }

  private get sessionsDir(): string {
    return join(this.options.agentDir, "sessions");
  }

  async start(ref: SessionRef = { kind: "recent" }): Promise<NeutralMessage[]> {
    const { agentDir, cwd } = this.options;
    await this.createModelRuntime();
    this.settingsManager = SettingsManager.create(cwd, agentDir);
    this.resourceLoader = new DefaultResourceLoader({
      cwd,
      agentDir,
      settingsManager: this.settingsManager,
      extensionFactories: [
        { name: "riocomposer", factory: this.bridgeExtension },
      ],
      appendSystemPrompt: [this.options.appendSystemPrompt],
    });
    await this.resourceLoader.reload();
    return this.openSession(ref);
  }

  async reloadModels(): Promise<NeutralMessage[]> {
    await this.createModelRuntime();
    const file = this.session?.sessionFile;
    return this.openSession(
      file ? { kind: "open", path: file } : { kind: "recent" },
    );
  }

  async openSession(ref: SessionRef): Promise<NeutralMessage[]> {
    const { cwd } = this.options;
    const sessionManager =
      ref.kind === "recent"
        ? SessionManager.continueRecent(cwd, this.sessionsDir)
        : ref.kind === "new"
          ? SessionManager.create(cwd, this.sessionsDir)
          : SessionManager.open(ref.path, this.sessionsDir);
    return this.openWith(sessionManager);
  }

  async send(
    text: string,
    images: ChatImage[] | undefined,
    mode: "start" | "followUp" | "steer",
  ): Promise<void> {
    const session = this.requireSession();
    const imageContent = images?.length
      ? images.map((image) => ({
          type: "image" as const,
          data: image.data,
          mimeType: image.mimeType,
        }))
      : undefined;
    await session.prompt(text, {
      images: imageContent,
      ...(mode === "start" ? {} : { streamingBehavior: mode }),
    });
  }

  async abort(): Promise<void> {
    await this.session?.abort();
  }

  isRunning(): boolean {
    return Boolean(this.session?.isStreaming);
  }

  async setTools(tools: AgentToolDefinition[]): Promise<void> {
    this.tools = tools;
    await this.session?.reload();
  }

  describe(): HarnessSessionInfo {
    const session = this.session;
    const model = this.hasUsableModel() ? session?.model : undefined;
    return {
      sessionId: session?.sessionId,
      sessionFile: session?.sessionFile,
      thinkingLevel: session?.thinkingLevel,
      model: model
        ? {
            provider: model.provider,
            id: model.id,
            name: model.name ?? model.id,
          }
        : undefined,
    };
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    const sessions = await SessionManager.list(
      this.options.cwd,
      this.sessionsDir,
    );
    return sessions
      .map((s) => ({
        id: s.id,
        path: s.path,
        name: s.name,
        firstMessage: s.firstMessage,
        modified: s.modified.getTime(),
        messageCount: s.messageCount,
      }))
      .sort((a, b) => b.modified - a.modified);
  }

  async listModels(): Promise<AgentModel[]> {
    if (!this.modelRuntime) return [];
    const available = await this.modelRuntime.getAvailable();
    return available.map((m) => ({
      provider: m.provider,
      id: m.id,
      name: m.name ?? m.id,
      backend: this.id,
    }));
  }

  /**
   * Connects one of pi's providers in Rio's dialogs: pick it, pick how to sign
   * in, then pi's own login asks for keys and codes. Claude subscriptions are
   * left to the Claude Code backend (ADR 0031).
   */
  async connect(): Promise<void> {
    const runtime = this.modelRuntime;
    if (!runtime) throw new HarnessNotReadyError();
    const { dialogs } = this.options;
    const providers = runtime
      .getProviders()
      .map((provider) => ({
        provider,
        methods: loginMethods(provider),
        connected: runtime.getProviderAuthStatus(provider.id).configured,
      }))
      .filter((p) => p.methods.length > 0)
      .sort(
        (a, b) =>
          Number(b.connected) - Number(a.connected) ||
          a.provider.name.localeCompare(b.provider.name),
      );
    const labels = providers.map(
      (p) => `${p.provider.name}${p.connected ? " (connected)" : ""}`,
    );
    const choice = await dialogs.select("Connect a provider…", labels);
    const picked = providers[labels.indexOf(choice ?? "")];
    if (!picked) return;
    const { methods } = picked;
    const methodLabel =
      methods.length === 1
        ? methods[0]?.label
        : await dialogs.select(
            `Sign in to ${picked.provider.name}`,
            methods.map((m) => m.label),
          );
    const method = methods.find((m) => m.label === methodLabel);
    if (!method) return;
    const controller = new AbortController();
    try {
      await runtime.login(picked.provider.id, method.type, {
        signal: controller.signal,
        prompt: async (prompt) => {
          if (prompt.type === "select") {
            const label = await dialogs.select(
              prompt.message,
              prompt.options.map((o) => o.label),
            );
            const id = prompt.options.find((o) => o.label === label)?.id;
            if (id === undefined) throw new Error("Cancelled");
            return id;
          }
          const value = await dialogs.input(prompt.message, {
            placeholder: prompt.placeholder,
            secret: prompt.type === "secret",
            signal: prompt.signal,
          });
          if (value === undefined) throw new Error("Cancelled");
          return value;
        },
        notify: (event) => {
          if (event.type === "auth_url") {
            dialogs.openExternal(event.url);
            dialogs.notify(
              event.instructions ??
                `Finish signing in to ${picked.provider.name} in your browser.`,
              "info",
            );
          } else if (event.type === "device_code") {
            dialogs.openExternal(event.verificationUri);
            dialogs.notify(
              `Enter the code ${event.userCode} at ${event.verificationUri}`,
              "info",
            );
          } else if (event.type === "info") {
            dialogs.notify(event.message, "info");
          }
        },
      });
    } catch (error) {
      controller.abort();
      if (error instanceof Error && error.message === "Cancelled") return;
      throw error;
    }
    dialogs.notify(`Connected ${picked.provider.name}.`, "info");
    void runtime.refresh().catch(() => {});
    await this.ensureUsableModel();
  }

  async setModel(provider: string, id: string): Promise<void> {
    const model = this.modelRuntime?.getModel(provider, id);
    if (!model) throw new Error(`Unknown model ${provider}/${id}`);
    await this.requireSession().setModel(model);
  }

  dispose(): void {
    this.unsubscribe?.();
    this.session?.dispose();
  }

  private async openWith(
    sessionManager: SessionManager,
  ): Promise<NeutralMessage[]> {
    if (!this.modelRuntime || !this.resourceLoader || !this.settingsManager) {
      throw new Error("Agent is not initialized");
    }
    this.unsubscribe?.();
    this.session?.dispose();

    const preferred = this.options.model
      ? this.modelRuntime.getModel(
          this.options.model.provider,
          this.options.model.id,
        )
      : undefined;
    const { session } = await createAgentSession({
      noTools: "builtin",
      cwd: this.options.cwd,
      agentDir: this.options.agentDir,
      modelRuntime: this.modelRuntime,
      resourceLoader: this.resourceLoader,
      settingsManager: this.settingsManager,
      sessionManager,
      ...(preferred ? { model: preferred } : {}),
    });
    this.session = session;
    await session.bindExtensions({
      mode: "rpc",
      uiContext: this.createUiContext() as never,
    });

    this.unsubscribe = session.subscribe((event) => {
      const translated = toHarnessEvent(event as never);
      if (translated) this.options.emit(translated);
    });

    await this.ensureUsableModel();
    return (session.messages as unknown as PiMessage[]).flatMap((message) => {
      const neutral = toNeutralMessage(message);
      return neutral ? [neutral] : [];
    });
  }

  setSystemSections(sections: SystemSection[]): void {
    this.sections = sections;
  }

  private bridgeExtension: ExtensionFactory = (pi) => {
    pi.on("tool_call", (event) => {
      const reason = this.options.guardToolCall?.(
        event.toolName,
        event.input as Record<string, unknown>,
      );
      return reason ? { block: true, reason } : undefined;
    });
    pi.on("before_agent_start", (event) => {
      const target = event.systemPromptOptions.sections;
      for (const tag of Object.keys(target)) {
        if (tag.startsWith(SECTION_PREFIX)) delete target[tag];
      }
      for (const section of this.sections) {
        target[sectionTag(section.id)] = section.text;
      }
    });
    for (const tool of this.tools) {
      pi.registerTool({
        name: tool.name,
        label: tool.label ?? tool.name,
        description: tool.description,
        parameters: tool.parameters as never,
        execute: async (_toolCallId, params, signal, onUpdate) => {
          const raw = await tool.execute(params, {
            signal,
            update: (text) =>
              onUpdate?.({
                content: [{ type: "text", text }],
                details: undefined,
              }),
          });
          const result: AgentToolResult =
            typeof raw === "string" ? { text: raw } : raw;
          if (result.isError) throw new Error(result.text);
          return {
            content: [
              { type: "text" as const, text: result.text },
              ...(result.images ?? []).map((image) => ({
                type: "image" as const,
                data: image.data,
                mimeType: image.mimeType,
              })),
            ],
            details: (result.details ?? {}) as never,
          };
        },
      });
    }
  };

  /** pi extension UI requests, answered with Riocomposer dialogs. */
  private createUiContext() {
    const { dialogs } = this.options;
    const implemented = {
      select: (title: string, options: string[]) =>
        dialogs.select(title, options),
      confirm: (title: string, message: string) =>
        dialogs.confirm(title, message),
      input: (title: string, placeholder?: string) =>
        dialogs.input(title, { placeholder }),
      notify: (message: string, type?: string) =>
        dialogs.notify(message, type === "error" ? "error" : "info"),
      editor: (title: string, prefill?: string) =>
        dialogs.input(title, { placeholder: prefill }),
    };
    // Terminal-only features (widgets, footers, raw input) are no-ops here.
    return new Proxy(implemented, {
      get: (target, prop) =>
        prop in target
          ? target[prop as keyof typeof target]
          : () => (prop === "onTerminalInput" ? () => {} : undefined),
    });
  }

  /**
   * pi's own providers (OpenRouter, OpenAI, …) work with their usual logins
   * and keys. Riocomposer's optional Anthropic-compatible endpoint is an
   * override of pi's anthropic provider; its token is handed over through the
   * environment so it is never written to disk.
   */
  private async createModelRuntime(): Promise<void> {
    const { agentDir, modelAccess } = this.options;
    const modelsPath = join(agentDir, "models.json");
    const credentials = await modelAccess.credentials();
    if (credentials) {
      process.env[ENDPOINT_TOKEN_ENV] = credentials.token;
      writeFileSync(
        modelsPath,
        JSON.stringify({
          providers: {
            [ENDPOINT_PROVIDER]: {
              baseUrl: credentials.baseUrl,
              apiKey: `$${ENDPOINT_TOKEN_ENV}`,
              authHeader: true,
            },
          },
        }),
      );
    } else {
      delete process.env[ENDPOINT_TOKEN_ENV];
      rmSync(modelsPath, { force: true });
    }
    this.modelRuntime = await ModelRuntime.create({
      authPath: join(agentDir, "auth.json"),
      modelsPath,
    });
    // Live catalogs (OpenRouter's, for one) update in the background, as in pi's own picker.
    void this.modelRuntime.refresh().catch(() => {});
  }

  /** pi defaults to a model even without credentials; prefer one that can actually run. */
  private async ensureUsableModel(): Promise<void> {
    const session = this.session;
    const runtime = this.modelRuntime;
    if (!session || !runtime) return;
    const current = session.model;
    if (current && runtime.hasConfiguredAuth(current.provider)) return;
    const available = await runtime.getAvailable().catch(() => []);
    const fallback =
      available.find((m) => m.provider === ENDPOINT_PROVIDER) ?? available[0];
    if (fallback) await session.setModel(fallback);
  }

  private hasUsableModel(): boolean {
    const model = this.session?.model;
    return Boolean(
      model && this.modelRuntime?.hasConfiguredAuth(model.provider),
    );
  }

  private requireSession(): AgentSession {
    if (!this.session) throw new HarnessNotReadyError();
    return this.session;
  }
}

/** How a provider can be signed in to from Rio; Claude subscriptions are left out (ADR 0031). */
export const loginMethods = (
  provider: Provider,
): { type: "api_key" | "oauth"; label: string }[] => [
  ...(provider.auth.oauth &&
  !(provider.auth.oauth.isSubscription && provider.id === ENDPOINT_PROVIDER)
    ? [
        {
          type: "oauth" as const,
          label:
            provider.auth.oauth.loginLabel ??
            `Sign in (${provider.auth.oauth.name})`,
        },
      ]
    : []),
  ...(provider.auth.apiKey?.login
    ? [{ type: "api_key" as const, label: provider.auth.apiKey.name }]
    : []),
];
