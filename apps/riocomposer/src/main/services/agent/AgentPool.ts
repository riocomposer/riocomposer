import type { AgentModel, AgentSessionSummary } from "@riocomposer/sdk";
import type { AgentToolDefinition, Disposable } from "@riocomposer/sdk/host";
import type { AgentHost } from "./AgentHost";

export type AgentPoolOptions = {
  createHost: (chatId: string) => AgentHost;
};

type PooledTool = {
  owner: string;
  tool: AgentToolDefinition;
  registrations: Map<string, Disposable>;
};

/**
 * Every chat tab of the agent panel is its own conversation, run by its own
 * AgentHost. The pool opens and closes them and gives each the same tools, so
 * extensions register a tool once.
 */
export class AgentPool {
  private readonly hosts = new Map<string, AgentHost>();
  private readonly tools = new Set<PooledTool>();

  constructor(private readonly options: AgentPoolOptions) {}

  /** Resumes the latest session when `fresh` is false, otherwise starts a new one. Opening an open chat does nothing. */
  open(chatId: string, options?: { fresh?: boolean }): Promise<void> {
    if (this.hosts.has(chatId)) return Promise.resolve();
    const host = this.options.createHost(chatId);
    this.hosts.set(chatId, host);
    for (const entry of this.tools) this.registerIn(entry, chatId, host);
    return host.start(options?.fresh ? { kind: "new" } : undefined);
  }

  close(chatId: string): void {
    const host = this.hosts.get(chatId);
    if (!host) return;
    this.hosts.delete(chatId);
    for (const entry of this.tools) entry.registrations.delete(chatId);
    void host.abort().catch(() => {});
    host.dispose();
  }

  /** Reopens every chat on a freshly built host, e.g. after the user picked another backend. */
  async reopenAll(): Promise<void> {
    const ids = [...this.hosts.keys()];
    for (const chatId of ids) this.close(chatId);
    await Promise.all(ids.map((chatId) => this.open(chatId)));
  }

  get(chatId: string): AgentHost {
    const host = this.hosts.get(chatId);
    if (!host) throw new Error(`There is no chat ${chatId}`);
    return host;
  }

  registerTool(owner: string, tool: AgentToolDefinition): Disposable {
    const entry: PooledTool = { owner, tool, registrations: new Map() };
    this.tools.add(entry);
    for (const [chatId, host] of this.hosts)
      this.registerIn(entry, chatId, host);
    return {
      dispose: () => {
        this.tools.delete(entry);
        for (const registration of entry.registrations.values())
          registration.dispose();
        entry.registrations.clear();
      },
    };
  }

  async listModels(): Promise<AgentModel[]> {
    const host = this.hosts.values().next().value;
    return host ? host.listModels() : [];
  }

  async listSessions(): Promise<AgentSessionSummary[]> {
    const host = this.hosts.values().next().value;
    return host ? host.listSessions() : [];
  }

  async reloadModels(): Promise<void> {
    for (const host of this.hosts.values()) await host.reloadModels();
  }

  dispose(): void {
    for (const host of this.hosts.values()) host.dispose();
    this.hosts.clear();
  }

  private registerIn(entry: PooledTool, chatId: string, host: AgentHost): void {
    entry.registrations.set(chatId, host.registerTool(entry.owner, entry.tool));
  }
}
