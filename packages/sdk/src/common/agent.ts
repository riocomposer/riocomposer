import type { Disposable } from "./disposable";

/**
 * A serializable projection of the agent's transcript, whichever backend runs
 * it (pi, Claude Code, Codex, OpenCode). The host keeps it up to date from the
 * backend's events, so UIs never depend on a backend.
 */
/** A base64-encoded image, e.g. one pasted into a prompt. */
export type ChatImage = { data: string; mimeType: string };

export type ChatPart =
  | { type: "text"; text: string }
  | ({ type: "image" } & ChatImage)
  | { type: "thinking"; text: string }
  | {
      type: "toolCall";
      toolCallId: string;
      toolName: string;
      args: unknown;
      status: "pending" | "running" | "done" | "error";
      /** Text output of the tool, possibly partial while running. */
      output?: string;
      durationMs?: number;
    };

export type ChatMessage = {
  id: string;
  role: "user" | "assistant" | "system";
  parts: ChatPart[];
  timestamp: number;
  /** Set on assistant messages that ended with an error. */
  error?: string;
};

export type AgentModel = {
  provider: string;
  id: string;
  name: string;
  /** The backend that runs it, e.g. "pi" or "claude-code" (ADR 0031). */
  backend?: string;
};

export type AgentState = {
  status: "starting" | "idle" | "running" | "error";
  /** The backend running this chat, as the user knows it, e.g. "Claude Code". */
  backend?: string;
  /** What to do when the backend has no model it can run, e.g. "Run `claude` and log in". */
  setupHint?: string;
  sessionId?: string;
  sessionFile?: string;
  cwd: string;
  model?: AgentModel;
  thinkingLevel?: string;
  /** Present when the agent could not start, e.g. no provider configured. */
  error?: string;
};

export type AgentSessionSummary = {
  id: string;
  path: string;
  name?: string;
  firstMessage: string;
  modified: number;
  messageCount: number;
};

export type AgentEvent =
  | { type: "state"; state: AgentState }
  | { type: "messages"; messages: ChatMessage[] }
  | { type: "message"; message: ChatMessage }
  | {
      type: "notification";
      message: string;
      level: "info" | "warning" | "error";
    };

/** One thing to do to get an agent working, with the command to run if there is one. */
export type AgentSetupStep = { text: string; command?: string };

/** An agent Rio can run its chats on, and whether it is ready (ADR 0031). */
export type AgentBackendStatus = {
  id: string;
  name: string;
  description: string;
  state: "ready" | "needs-setup" | "unavailable";
  /** One line under the name: "Claude Pro plan", "Not logged in", "Installed, but won't start". */
  summary: string;
  /** What to do when it is not ready. */
  steps: AgentSetupStep[];
};

export type AgentChatClient = {
  getState(): Promise<AgentState>;
  getMessages(): Promise<ChatMessage[]>;
  /** Sends a prompt; while a run is active it is queued as a follow-up. */
  prompt(text: string, images?: ChatImage[]): Promise<void>;
  /** Interrupts the current run with a new instruction. */
  steer(text: string, images?: ChatImage[]): Promise<void>;
  abort(): Promise<void>;
  newSession(): Promise<void>;
  listSessions(): Promise<AgentSessionSummary[]>;
  switchSession(path: string): Promise<void>;
  listModels(): Promise<AgentModel[]>;
  setModel(provider: string, id: string): Promise<void>;
  /**
   * Helps the user give the agent a model, in dialogs the backend drives: pi
   * logs in to a provider (OpenRouter, OpenAI, …); Claude Code and Codex check
   * their own login and say how to log in.
   */
  connect(): Promise<void>;
  onEvent(listener: (event: AgentEvent) => void): Disposable;
};

/** Every conversation with the agent is a chat, a tab in the agent panel; they run in parallel. */
export type AgentClient = {
  /** The conversation behind one tab of the agent panel. */
  chat(chatId: string): AgentChatClient;
  listModels(): Promise<AgentModel[]>;
  /** Every agent that can run the chats, checked now, and which one does. */
  listBackends(): Promise<{ current: string; backends: AgentBackendStatus[] }>;
  /** Makes an agent run the chats; they reopen on it. */
  selectBackend(id: string): Promise<void>;
};

export type AgentChatTab = {
  id: string;
  title: string;
  running: boolean;
};

export type AgentChatsApi = {
  /**
   * Opens a new chat tab with its own conversation, shows the panel and focuses
   * the input. With `message`, that first message is sent as soon as the agent
   * is ready. Returns the chat id.
   */
  open(options?: { title?: string; message?: string }): string;
  /** The first message a chat was opened with, once: the chat sends it. */
  takeInitialMessage(chatId: string): string | undefined;
  /** Closes a tab and ends its conversation (the last tab cannot be closed). */
  close(chatId: string): void;
  activate(chatId: string): void;
  /** The tab being shown. */
  activeId(): string;
  list(): AgentChatTab[];
  onDidChange(listener: () => void): Disposable;
};
