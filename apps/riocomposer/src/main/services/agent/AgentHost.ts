import type {
  AgentEvent,
  AgentModel,
  AgentSessionSummary,
  AgentState,
  ChatImage,
  ChatMessage,
} from "@riocomposer/sdk";
import type { AgentToolDefinition, Disposable } from "@riocomposer/sdk/host";
import type { SystemSection } from "../../../common/agentPrompts";
import {
  type AgentHarness,
  type HarnessEvent,
  HarnessNotReadyError,
  type NeutralMessage,
  type SessionRef,
} from "./harness/AgentHarness";
import { Transcript } from "./Transcript";

export type AgentHostOptions = {
  cwd: string;
  /** Builds the harness that runs the agent; it reports progress through `emit`. */
  createHarness: (emit: (event: HarnessEvent) => void) => AgentHarness;
  onEvent: (event: AgentEvent) => void;
};

type RegisteredTool = { owner: string; tool: AgentToolDefinition };

/**
 * Exposes an agent through a small, serializable API, whichever harness runs
 * it. Owns the state, the transcript and the tools Riocomposer extensions
 * contribute; the harness only drives the agent loop.
 */
export class AgentHost {
  private readonly harness: AgentHarness;
  private transcript: Transcript;
  private tools = new Map<string, RegisteredTool>();
  private toolsDirty = false;
  private sessionOpen = false;
  private state: AgentState;
  private pendingMessages = new Map<string, ChatMessage>();
  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly options: AgentHostOptions) {
    this.transcript = new Transcript((message) => this.queueMessage(message));
    this.harness = options.createHarness((event) =>
      this.handleHarnessEvent(event),
    );
    this.state = {
      status: "starting",
      cwd: options.cwd,
      backend: this.harness.name,
      setupHint: this.harness.setupHint,
    };
  }

  async start(ref?: SessionRef): Promise<void> {
    try {
      this.sessionOpened(await this.harness.start(ref));
      await this.applyPendingToolChanges();
      void this.harness
        .listModels()
        .then(() => this.syncState())
        .catch(() => {});
    } catch (error) {
      this.setState({ status: "error", error: errorMessage(error) });
    }
  }

  getState(): AgentState {
    return this.state;
  }

  getMessages(): ChatMessage[] {
    return this.transcript.all;
  }

  registerTool(owner: string, tool: AgentToolDefinition): Disposable {
    const entry = { owner, tool };
    this.tools.set(tool.name, entry);
    this.markToolsDirty();
    return {
      dispose: () => {
        if (this.tools.get(tool.name) !== entry) return;
        this.tools.delete(tool.name);
        this.markToolsDirty();
      },
    };
  }

  async prompt(text: string, images?: ChatImage[]): Promise<void> {
    this.requireSession();
    if (this.harness.isRunning()) {
      await this.ready(() => this.harness.send(text, images, "followUp"));
      return;
    }
    await this.applyPendingToolChanges();
    this.harness.send(text, images, "start").catch((error) => {
      this.options.onEvent({
        type: "notification",
        message: errorMessage(error),
        level: "error",
      });
      this.setState({ status: "idle" });
    });
  }

  setSystemSections(sections: SystemSection[]): void {
    this.harness.setSystemSections(sections);
  }

  async steer(text: string, images?: ChatImage[]): Promise<void> {
    this.requireSession();
    if (this.harness.isRunning()) {
      await this.ready(() => this.harness.send(text, images, "steer"));
    } else {
      await this.prompt(text, images);
    }
  }

  async abort(): Promise<void> {
    await this.harness.abort();
  }

  async newSession(): Promise<void> {
    await this.openSession({ kind: "new" });
  }

  async switchSession(path: string): Promise<void> {
    await this.openSession({ kind: "open", path });
  }

  listSessions(): Promise<AgentSessionSummary[]> {
    return this.harness.listSessions();
  }

  listModels(): Promise<AgentModel[]> {
    return this.harness.listModels();
  }

  async setModel(provider: string, id: string): Promise<void> {
    await this.ready(() => this.harness.setModel(provider, id));
    this.syncState();
  }

  async connect(): Promise<void> {
    await this.harness.connect();
    if (this.sessionOpen) this.syncState();
    else await this.start();
  }

  async reloadModels(): Promise<void> {
    if (this.harness.isRunning()) {
      throw new Error("Wait for the current run to finish first");
    }
    try {
      this.sessionOpened(await this.harness.reloadModels());
      await this.applyPendingToolChanges();
    } catch (error) {
      this.sessionOpen = false;
      this.setState({ status: "error", error: errorMessage(error) });
    }
  }

  dispose(): void {
    this.harness.dispose();
  }

  private handleHarnessEvent(event: HarnessEvent): void {
    this.transcript.apply(event);
    switch (event.type) {
      case "run_start":
        this.setState({ status: "running" });
        break;
      case "run_settled":
        // Some backends assign their session id on the first turn.
        this.syncState("idle");
        void this.applyPendingToolChanges();
        break;
      case "notice":
        this.options.onEvent({
          type: "notification",
          message: event.message,
          level: event.level,
        });
        break;
    }
  }

  private async openSession(ref: SessionRef): Promise<void> {
    if (this.harness.isRunning())
      throw new Error("Stop the agent before changing sessions.");
    this.sessionOpened(await this.harness.openSession(ref));
    // Tools registered while the session was being opened are applied now.
    await this.applyPendingToolChanges();
  }

  private sessionOpened(history: NeutralMessage[]): void {
    this.sessionOpen = true;
    this.transcript.reset(history);
    this.options.onEvent({ type: "messages", messages: this.transcript.all });
    this.syncState("idle");
  }

  private markToolsDirty(): void {
    this.toolsDirty = true;
    if (this.sessionOpen && !this.harness.isRunning()) {
      void this.applyPendingToolChanges();
    }
  }

  /** Changing tools mid-run would disturb the agent, so changes wait for idle. */
  private async applyPendingToolChanges(): Promise<void> {
    if (!this.toolsDirty || !this.sessionOpen || this.harness.isRunning())
      return;
    this.toolsDirty = false;
    try {
      await this.harness.setTools([...this.tools.values()].map((t) => t.tool));
    } catch (error) {
      this.options.onEvent({
        type: "notification",
        message: `Reloading agent tools failed: ${errorMessage(error)}`,
        level: "error",
      });
    }
  }

  private syncState(status?: AgentState["status"]): void {
    const info = this.harness.describe();
    this.setState({
      status: status ?? this.state.status,
      sessionId: info.sessionId,
      sessionFile: info.sessionFile,
      thinkingLevel: info.thinkingLevel,
      model: info.model,
      error: undefined,
    });
  }

  private setState(patch: Partial<AgentState>): void {
    this.state = { ...this.state, ...patch };
    this.options.onEvent({ type: "state", state: this.state });
  }

  private queueMessage(message: ChatMessage): void {
    this.pendingMessages.set(message.id, message);
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      for (const pending of this.pendingMessages.values()) {
        this.options.onEvent({
          type: "message",
          message: structuredClone(pending),
        });
      }
      this.pendingMessages.clear();
    }, 33);
  }

  private requireSession(): void {
    if (!this.sessionOpen) throw this.notReady();
  }

  /** Reports "not ready" with the startup error, when there is one. */
  private async ready<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (error instanceof HarnessNotReadyError) throw this.notReady();
      throw error;
    }
  }

  private notReady(): Error {
    return new Error(this.state.error ?? "The agent is still starting");
  }
}

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
