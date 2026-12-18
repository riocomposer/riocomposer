import type {
  ApprovalRequest,
  Caller,
  CommandSummary,
} from "@riocomposer/core";
import type {
  AgentBackendStatus,
  AgentEvent,
  AgentModel,
  AgentSessionSummary,
  AgentState,
  AppInfo,
  ChatImage,
  ChatMessage,
  DirectoryEntry,
  FileChange,
  FileStat,
  Layout,
  PromptDefinition,
  PromptInfo,
  ViewsSettings,
} from "@riocomposer/sdk";
import type {
  Keybinding,
  PathCheckOptions,
  PathCheckResult,
  PathPickerOptions,
} from "@riocomposer/ui";
import type { AgentBackendId } from "./agentBackends";
import type { PromptRef } from "./agentPrompts";

/**
 * The contract between the UI (renderer) and the host. Everything the UI can
 * do goes through here, so the host can run in Electron's main process today
 * and behind a WebSocket on a remote machine later, with no UI changes.
 */

export type Settings = {
  theme: string;
  keybindings: Keybinding[];
  /** Rename, hide or reorder views (the left bar), and give a view its own instructions for the agent. */
  views: ViewsSettings;
  agent: {
    /** Which agent runs the chats; pi when unset. */
    backend?: AgentBackendId;
    /** Working directory for the agent; defaults to the user's home. */
    cwd?: string;
    /** pi's model. */
    model?: { provider: string; id: string };
    thinkingLevel?: string;
    /**
     * An Anthropic-compatible endpoint (such as a LiteLLM proxy) added to pi's
     * own providers. `token` names an environment variable (`$NAME`), never a value.
     */
    endpoint?: { baseUrl?: string; token?: string };
    claudeCode?: {
      model?: string;
      /** An Anthropic API key as `$NAME`; without it, your Claude Code login is used. */
      apiKey?: string;
      /** The `claude` binary to run instead of the bundled one. */
      executable?: string;
    };
    codex?: { model?: string; executable?: string };
  };
  /** Rio's commands for agents outside the app, such as Claude Code, over MCP on 127.0.0.1 (ADR 0030). */
  mcp?: { enabled?: boolean; port?: number };
};

export type HostMethods = {
  "app.info": () => AppInfo;
  "app.openExternal": (url: string) => void;
  /** Opens the native file/folder dialog; resolves to the chosen path, `~/…` inside the home folder. */
  "dialogs.pickPath": (options: PathPickerOptions) => string | undefined;
  "dialogs.checkPath": (
    path: string,
    options: PathCheckOptions,
  ) => PathCheckResult;

  "fs.readText": (path: string) => string;
  "fs.writeText": (path: string, content: string) => void;
  "fs.stat": (path: string) => FileStat | undefined;
  "fs.readDirectory": (path: string) => DirectoryEntry[];
  "fs.mkdir": (path: string) => void;
  "fs.delete": (path: string, recursive: boolean) => void;
  "fs.rename": (from: string, to: string) => void;
  "fs.watch": (path: string, recursive: boolean) => string;
  "fs.unwatch": (watchId: string) => void;
  /** An OS-generated thumbnail as a data URL (macOS and Windows), or undefined. */
  "fs.thumbnail": (path: string, size: number) => string | undefined;

  /** Opens the file with its default app. */
  "shell.openPath": (path: string) => void;
  "shell.showItemInFolder": (path: string) => void;
  /** Shows the macOS Quick Look panel; false where unsupported. */
  "shell.quickLook": (path: string) => boolean;

  "settings.get": () => Settings;
  /** Saves `theme` in `~/.riocomposer/settings.json` (the Color Theme command). */
  "settings.setTheme": (themeId: string) => void;
  "layout.load": () => Layout | undefined;
  "layout.save": (layout: Layout) => void;

  "storage.get": (scope: string, key: string) => unknown;
  "storage.set": (scope: string, key: string, value: unknown) => void;

  /** Starts the conversation behind a chat tab. The first chat resumes the latest session, others start a new one. Opening an open chat does nothing. */
  /** The host's commands, which the workbench mirrors (ADR 0030). */
  "commands.host": () => CommandSummary[];
  /** Runs any command through the router, for a person or (from rio-dev) an agent. */
  "commands.run": (id: string, args: unknown, caller: Caller) => unknown;
  "agent.open": (chatId: string, options?: { fresh?: boolean }) => void;
  "agent.close": (chatId: string) => void;
  "agent.getState": (chatId: string) => AgentState;
  "agent.getMessages": (chatId: string) => ChatMessage[];
  "agent.prompt": (chatId: string, text: string, images?: ChatImage[]) => void;
  "agent.steer": (chatId: string, text: string, images?: ChatImage[]) => void;
  "agent.abort": (chatId: string) => void;
  "agent.setSystemSections": (chatId: string, sections: PromptRef[]) => void;
  "prompts.list": () => PromptInfo[];
  "prompts.render": (id: string, values?: Record<string, string>) => string;
  "prompts.register": (
    definition: PromptDefinition,
    extensionId: string,
  ) => void;
  "prompts.unregister": (id: string, extensionId: string) => void;
  "agent.newSession": (chatId: string) => void;
  "agent.listSessions": () => AgentSessionSummary[];
  "agent.switchSession": (chatId: string, path: string) => void;
  "agent.listModels": () => AgentModel[];
  "agent.setModel": (chatId: string, provider: string, id: string) => void;
  "agent.connect": (chatId: string) => void;
  "agent.backends": () => {
    current: string;
    backends: AgentBackendStatus[];
  };
  "agent.selectBackend": (id: string) => void;

  /** Calls a method registered by a built-in's host half. */
  "extensions.call": (
    extensionId: string,
    method: string,
    args: unknown[],
  ) => unknown;

  /** Answers a request the host sent with the `renderer.request` event. */
  "renderer.respond": (
    requestId: string,
    result: { ok: true; value: unknown } | { ok: false; error: string },
  ) => void;
};

export type HostEvents = {
  "fs.change": { watchId: string; change: FileChange };
  "settings.changed": Settings;
  "prompts.changed": undefined;
  "layout.changedOnDisk": Layout;
  "agent.event": { chatId: string; event: AgentEvent };
  "extensions.event": { extensionId: string; event: string; payload: unknown };
  /** The host's commands changed; the workbench mirrors them (ADR 0030). */
  "commands.hostChanged": CommandSummary[];
  "renderer.request": {
    requestId: string;
    method: keyof RendererMethods;
    args: unknown[];
  };
};

export type BlockBounds = {
  x: number;
  y: number;
  width: number;
  height: number;
};

/** Things only the UI knows or can do, which the host (and so the agent) may ask for. */
export type RendererMethods = {
  /** The workbench's own commands, for the router (ADR 0030). */
  "commands.listLocal": () => CommandSummary[];
  /** Runs one of the workbench's own commands for a caller the router has already let through. */
  "commands.runLocal": (id: string, args: unknown, caller: Caller) => unknown;
  "commands.describe": (id: string, args: unknown) => string;
  /** Shows an approval card; resolves with the indexes of the accepted items. */
  "approvals.request": (request: ApprovalRequest) => number[];
  /** Where a part (`left`, `center`, `bottom`, `right`) or a widget's tab is on screen. */
  "screen.bounds": (area: {
    part?: string;
    widget?: string;
  }) => BlockBounds | undefined;
  /** Resolves when the screen has caught up with its work (ADR 0029). */
  "screen.whenIdle": (options: { timeoutMs: number; ignore?: string[] }) => {
    idle: boolean;
    waitedMs: number;
    busy: string[];
  };
  "dialogs.confirm": (title: string, message?: string) => boolean;
  "dialogs.input": (
    title: string,
    options: {
      placeholder?: string;
      defaultValue?: string;
      secret?: boolean;
      dialogId?: string;
    },
  ) => string | undefined;
  "dialogs.cancelInput": (dialogId: string) => void;
  "dialogs.select": (title: string, options: string[]) => string | undefined;
  notify: (message: string, level: "info" | "error") => void;
};

type Promisable<T> = T | Promise<T>;

export type HostMethodHandlers = {
  [K in keyof HostMethods]: (
    ...args: Parameters<HostMethods[K]>
  ) => Promisable<ReturnType<HostMethods[K]>>;
};

/** What the renderer sees: a typed client over some transport. */
export type HostConnection = {
  invoke<K extends keyof HostMethods>(
    method: K,
    ...args: Parameters<HostMethods[K]>
  ): Promise<ReturnType<HostMethods[K]>>;
  on<K extends keyof HostEvents>(
    event: K,
    listener: (payload: HostEvents[K]) => void,
  ): () => void;
};

/** The raw, untyped bridge a transport exposes (e.g. Electron preload). */
export type HostBridge = {
  invoke(method: string, args: unknown[]): Promise<unknown>;
  on(event: string, listener: (payload: unknown) => void): () => void;
};

export const INVOKE_CHANNEL = "riocomposer:invoke";
export const EVENT_CHANNEL = "riocomposer:event";
