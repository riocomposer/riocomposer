import type {
  AgentModel,
  AgentSessionSummary,
  ChatImage,
} from "@riocomposer/sdk";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import type { SystemSection } from "../../../../common/agentPrompts";

/**
 * The seam between the shared AgentHost and one agent backend (ADR 0031): pi,
 * Claude Code or Codex, chosen by `agent.backend`. A harness only
 * drives its agent loop and translates it into neutral messages and events;
 * state, the transcript, the tool registry and the UI contract are shared by
 * every harness, so the UI never knows which backend runs.
 */

export type AgentDialogs = {
  confirm(title: string, message?: string): Promise<boolean>;
  input(
    title: string,
    options?: { placeholder?: string; secret?: boolean; signal?: AbortSignal },
  ): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
  notify(message: string, level: "info" | "error"): void;
  openExternal(url: string): void;
};

export type NeutralContent =
  | { type: "text"; text: string }
  | { type: "thinking"; text: string }
  | { type: "toolCall"; id: string; name: string; arguments: unknown }
  | { type: "image"; data: string; mimeType: string };

export type NeutralMessage =
  | {
      role: "user" | "assistant";
      content: NeutralContent[];
      timestamp?: number;
      /** Set when the message ended with an error. */
      error?: string;
    }
  | {
      role: "toolResult";
      toolCallId: string;
      output?: string;
      isError?: boolean;
    };

export type HarnessEvent =
  | { type: "run_start" }
  | { type: "run_settled" }
  | { type: "message_start"; message: NeutralMessage }
  /** A full snapshot of the message being streamed, not a delta. */
  | { type: "message_update"; message: NeutralMessage }
  | { type: "tool_start"; toolCallId: string; args?: unknown }
  | { type: "tool_update"; toolCallId: string; output?: string }
  | {
      type: "tool_end";
      toolCallId: string;
      output?: string;
      isError: boolean;
      durationMs?: number;
    }
  | { type: "notice"; message: string; level: "info" | "warning" | "error" };

export type HarnessCapabilities = {
  /** Can inject an instruction into a running turn. */
  steer: boolean;
};

export type HarnessSessionInfo = {
  sessionId?: string;
  sessionFile?: string;
  thinkingLevel?: string;
  /** Undefined until the harness has a model it can actually run. */
  model?: AgentModel;
};

export type SessionRef =
  | { kind: "recent" }
  | { kind: "new" }
  | { kind: "open"; path: string };

export type AgentHarness = {
  readonly id: string;
  /** The backend as the user knows it, e.g. "Claude Code". */
  readonly name: string;
  /** What the user does when there is no model to run, e.g. log in. */
  readonly setupHint: string;
  readonly capabilities: HarnessCapabilities;
  /** Initializes the runtime and opens a session (the most recent by default); returns its history. */
  start(ref?: SessionRef): Promise<NeutralMessage[]>;
  openSession(ref: SessionRef): Promise<NeutralMessage[]>;
  /** "start" resolves when the whole run ends; progress arrives as events. */
  send(
    text: string,
    images: ChatImage[] | undefined,
    mode: "start" | "followUp" | "steer",
  ): Promise<void>;
  abort(): Promise<void>;
  isRunning(): boolean;
  /**
   * Replaces the pieces of the system prompt that views contribute through
   * their prompts. They apply from the next run on and stay until replaced.
   */
  setSystemSections(sections: SystemSection[]): void;
  /** Replaces the tools contributed by Riocomposer. Only called while idle. */
  setTools(tools: AgentToolDefinition[]): Promise<void>;
  describe(): HarnessSessionInfo;
  listSessions(): Promise<AgentSessionSummary[]>;
  listModels(): Promise<AgentModel[]>;
  setModel(provider: string, id: string): Promise<void>;
  /**
   * Helps the user give the backend a model it can run: pi logs in to a
   * provider in Rio's dialogs; others check their own login and say how to
   * log in. Reports through notices; throws when there is still no model.
   */
  connect(): Promise<void>;
  /** Re-reads the model endpoint and credentials, then reopens the current session. */
  reloadModels(): Promise<NeutralMessage[]>;
  dispose(): void;
};

/** Thrown when a call needs a runtime or session that is not up yet. */
export class HarnessNotReadyError extends Error {
  constructor() {
    super("The agent is still starting");
  }
}
