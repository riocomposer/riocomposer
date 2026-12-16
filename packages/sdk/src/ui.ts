import type {
  CommandDefinition,
  IconComponent,
  Keybinding,
  RiocomposerTheme,
} from "@riocomposer/ui";
import type { ComponentType } from "react";
import type { AgentChatsApi, AgentClient } from "./common/agent";
import type { Disposable } from "./common/disposable";
import type { ExtensionInfo } from "./common/extension";
import type { FileSystem } from "./common/fs";
import type { Layout, OpenWidgetOptions } from "./common/layout";
import type { RiocomposerPaths } from "./common/paths";
import type { PromptDefinition, PromptInfo } from "./common/prompt";
import type { ViewLayoutTemplate, ViewPosition } from "./common/view";

export type WidgetProps<TState = unknown> = {
  /** Id of the block this instance lives in. */
  blockId: string;
  /** Persisted per-instance state (undefined until first set, unless defaultState is given). */
  state: TState;
  /** Persists state into the layout; survives reloads and restarts. */
  setState: (state: TState) => void;
  /** Sets the block header title (e.g. the open file name). */
  setTitle: (title: string | undefined) => void;
  isFocused: boolean;
  ctx: UiContext;
};

export type WidgetDefinition<TState = any> = {
  /** Globally unique, namespaced by extension, e.g. "jira.myTickets". */
  id: string;
  title: string;
  description?: string;
  icon?: IconComponent;
  defaultState?: TState;
  component: ComponentType<WidgetProps<TState>>;
};

export type StatusItemProps = { ctx: UiContext };

/**
 * One item in the status bar, the strip under the whole app that is visible
 * in every view: remaining credits, a sync state, a build result. The
 * component is a normal React component; keep it one line tall (h-6) and
 * small, and make it clickable if there is something to do about it.
 */
export type StatusItemDefinition = {
  /** Globally unique, namespaced by extension, e.g. "credits.balance". */
  id: string;
  /** Which end of the bar it sits at. Default "right". */
  alignment?: "left" | "right";
  /** Lower comes first within its end. Default 0; ties keep registration order. */
  priority?: number;
  component: ComponentType<StatusItemProps>;
};

export type OverlayProps = { ctx: UiContext };

/**
 * Something that floats above every view, like the work tray: not part of any
 * view's layout, and visible whichever view is showing. It sits in a corner and
 * should take no space when it has nothing to show (render null).
 */
export type OverlayDefinition = {
  /** Globally unique, namespaced by extension, e.g. "factory.workTray". */
  id: string;
  position: "bottom-left";
  component: ComponentType<OverlayProps>;
};

export type OverlaysApi = {
  register(overlay: OverlayDefinition): Disposable;
  getAll(): OverlayDefinition[];
};

export type StatusBarApi = {
  register(item: StatusItemDefinition): Disposable;
  getAll(): StatusItemDefinition[];
};

/** A file being previewed. `url` streams its bytes and changes whenever the file does. */
export type PreviewFile = {
  path: string;
  name: string;
  /** Lowercase, without the dot ("" when there is none). */
  extension: string;
  size: number;
  mtimeMs: number;
  url: string;
  /** True when the first 8 KB contain a NUL byte or invalid UTF-8. */
  isBinary: boolean;
};

/** The file system as the UI sees it: the host's, plus ways to load files by URL. */
export type UiFileSystem = FileSystem & {
  /** A URL (img/video/iframe/fetch with Range) that streams the file. Pass `mtimeMs` to bust caches. */
  resourceUrl(path: string, version?: number): string;
  /** OS thumbnail as a data URL (macOS/Windows; covers HEIC, PSD, Office, …), or undefined. */
  thumbnail(path: string, size?: number): Promise<string | undefined>;
  /** Stats and sniffs a file for previewing; undefined if it is missing or not a file. */
  describe(path: string): Promise<PreviewFile | undefined>;
};

export type ShellApi = {
  /** Opens with the file's default app. */
  openPath(path: string): Promise<void>;
  /** Shows the file in Finder / Explorer. */
  showItemInFolder(path: string): Promise<void>;
  /** macOS Quick Look panel. Resolves false where unavailable. */
  quickLook(path: string): Promise<boolean>;
};

export type DialogsApi = {
  confirm(title: string, message?: string): Promise<boolean>;
  input(
    title: string,
    options?: { placeholder?: string; defaultValue?: string; secret?: boolean },
  ): Promise<string | undefined>;
  select(title: string, options: string[]): Promise<string | undefined>;
  /** The system's file or folder dialog. Resolves to the chosen path (`~/…` inside the home folder), or undefined. */
  pickPath(options: {
    kind: "folder" | "file";
    title?: string;
    defaultPath?: string;
  }): Promise<string | undefined>;
  /**
   * The command-palette list: a searchable list in a modal. Pass the items, or a
   * promise of them, and placeholders show until they arrive. Resolves with the
   * chosen item, or undefined when the user backs out.
   */
  pick(
    placeholder: string,
    items: PickItem[] | Promise<PickItem[]>,
  ): Promise<PickItem | undefined>;
};

export type PickItem = {
  id: string;
  label: string;
  subtitle?: string;
  /** A star at the end of the row; pressing it calls `set` and does not choose the item. */
  star?: {
    on: boolean;
    title: string;
    set: (on: boolean) => Promise<void>;
  };
};

/** One thing the agent wants to do, shown for the user to approve. */
export type ApprovalItem = {
  title: string;
  /** What it will do, with its arguments. */
  detail?: string;
  /** Why the agent suggests it. */
  why?: string;
};

/** A question from the agent with OK and Cancel. `selectable` lets the user accept only some of the items. */
export type ApprovalRequest = {
  id: string;
  title: string;
  items: ApprovalItem[];
  selectable: boolean;
};

export type ApprovalsApi = {
  /** What is waiting for an answer, newest last. */
  list(): ApprovalRequest[];
  onDidChange(listener: () => void): Disposable;
  /** Answers a request with the indices of the items accepted; none is a no. */
  resolve(id: string, accepted: number[]): void;
  /** Declines everything waiting, e.g. because the user moved on. */
  cancelAll(): void;
};

export type LayoutApi = {
  get(): Layout;
  onDidChange(listener: (layout: Layout) => void): Disposable;
  focusBlock(blockId: string): void;
  setBlockState(blockId: string, state: unknown): void;
  /** Adds a block showing the widget to a view (the active one by default); returns its id. */
  openWidget(widgetId: string, options?: OpenWidgetOptions): string | undefined;
  closeBlock(blockId: string): void;
};

/**
 * One button in the title bar while a view is showing. It runs a command, so
 * whatever it does is also available to the palette and to the agent.
 */
export type ViewToolbarItem = {
  /** The command the button runs. Disabled if no such command exists. */
  command: string;
  /** Arguments passed to the command. */
  args?: unknown;
  title: string;
  /** A component, or a lucide icon name such as "refresh-cw". */
  icon: IconComponent | string;
};

/**
 * A view: one entry in the left bar, holding a dock of widgets. `layout` is
 * where the view starts; from then on the arrangement is the user's: widgets
 * can be added, closed, dragged, resized and maximized.
 */
export type ViewDefinition = {
  /** Globally unique, namespaced by extension, e.g. "jira.board". */
  id: string;
  title: string;
  /** A component, or a lucide icon name such as "server". */
  icon?: IconComponent | string;
  description?: string;
  /** "bottom" pins the view to the bottom of the left bar, like Settings. Default: "top". */
  position?: ViewPosition;
  /** Default ordering within its group; lower comes first. Default: 100. */
  order?: number;
  /** Draws a line below this view in the left bar. */
  separatorAfter?: boolean;
  layout: ViewLayoutTemplate;
  /** Buttons shown in the title bar while this view is active; each runs a command. */
  toolbar?: ViewToolbarItem[];
};

/** A view as the left bar shows it: its definition with the user's `settings.json` applied. */
export type ViewInfo = {
  id: string;
  title: string;
  icon?: IconComponent;
  description?: string;
  position: ViewPosition;
  separatorAfter?: boolean;
  layout: ViewLayoutTemplate;
  toolbar: ViewToolbarItem[];
  hidden: boolean;
  extensionId?: string;
};

export type ViewsApi = {
  /** Adds a view (or replaces one with the same id). `settings.json` can still rename, hide or reorder it. */
  register(view: ViewDefinition): Disposable;
  /** Every view, hidden ones included, in left-bar order. */
  getAll(): ViewInfo[];
  active(): ViewInfo | undefined;
  show(id: string): void;
  onDidChange(listener: () => void): Disposable;
};

/** Data for a prompt's `{{variables}}`, possibly computed when the prompt is used. */
export type PromptValues =
  | Record<string, string>
  | (() => Record<string, string> | Promise<Record<string, string>>);

/**
 * A catalogued prompt shown on the agent panel. It names a prompt that exists
 * in the prompt catalog and supplies its data; the wording is never given here.
 * Whether it goes in the system prompt or in front of a message is a property
 * of the catalogued prompt.
 */
export type AgentPrompt = {
  /** Attaching the same id again replaces it. */
  id: string;
  /** Shown as a tag above the chat input. */
  label: string;
  /** The id of a prompt in the catalog. */
  promptId: string;
  values?: PromptValues;
};

/** The prompt catalog: every prompt that exists, read-only, and where extensions add theirs. */
export type PromptsApi = {
  list(): Promise<PromptInfo[]>;
  /** A prompt with its data filled in. */
  render(id: string, values?: Record<string, string>): Promise<string>;
  /** Adds a prompt to the catalog until the extension unloads. Ids are unique. */
  register(definition: PromptDefinition): Disposable;
  onDidChange(listener: () => void): Disposable;
};

/** What one chat is about: the agent's own prompt, the active view's pinned ones, and the one this chat was opened with. */
export type AgentChatPromptsApi = {
  list(): AgentPromptChip[];
  /** The text of a listed prompt, as the agent is told it. */
  read(id: string): Promise<string>;
  /** Removes what the user chose; pinned prompts stay. */
  remove(id: string): void;
  onDidChange(listener: () => void): Disposable;
  /**
   * Puts the prompts in front of a message. What the conversation already
   * holds is not repeated; call `commit` once the message was sent.
   */
  compose(text: string): Promise<{ text: string; commit(): void }>;
  /** The conversation was replaced, so the next message carries everything again. */
  reset(): void;
};

export type AgentPromptsApi = {
  /**
   * Makes the agent talk about something: opens a new chat tab, attaches the
   * prompt there with an x to remove it and sends `question` as its first
   * message.
   */
  attach(prompt: AgentPrompt, question: string): void;
  /**
   * What every chat is always about while `viewId` is showing, set from
   * code and not removable by the user. Dispose to unpin.
   */
  pinToView(viewId: string, prompt: AgentPrompt): Disposable;
  chat(chatId: string): AgentChatPromptsApi;
};

export type AgentPromptChip = {
  id: string;
  label: string;
  /** False for a prompt pinned by code, and for the agent's own base prompt. */
  removable: boolean;
  placement: "message" | "system";
};

export type WidgetRegistryApi = {
  register<TState>(widget: WidgetDefinition<TState>): Disposable;
  getAll(): WidgetDefinition[];
};

/** Key/value storage scoped to the extension, persisted by the host. */
export type StorageApi = {
  get<T = unknown>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
};

/** Calls into this extension's own host half. */
export type HostChannel = {
  call<T = unknown>(method: string, ...args: unknown[]): Promise<T>;
  on<T = unknown>(event: string, listener: (payload: T) => void): Disposable;
};

export type AppInfo = RiocomposerPaths & {
  version: string;
  platform: string;
};

export type UiContext = {
  extension: Pick<ExtensionInfo, "id" | "displayName" | "path">;
  paths: RiocomposerPaths;
  widgets: WidgetRegistryApi;
  /** Items shown in the status bar at the bottom of every view. */
  statusBar: StatusBarApi;
  /** Floating boxes above every view, e.g. the tray of Claude's running work. */
  overlays: OverlaysApi;
  views: ViewsApi;
  commands: {
    register<TArgs, TResult>(
      command: CommandDefinition<TArgs, TResult>,
    ): Disposable;
    execute<TResult = unknown>(id: string, args?: unknown): Promise<TResult>;
    /** Every registered command. */
    getAll(): CommandDefinition[];
  };
  keybindings: { register(binding: Keybinding): Disposable };
  themes: {
    register(theme: RiocomposerTheme): Disposable;
    getAll(): RiocomposerTheme[];
    active(): RiocomposerTheme;
    /** Activates a theme for this session. The saved theme is `theme` in `~/.riocomposer/settings.json`. */
    setActive(id: string): void;
    onDidChange(listener: (theme: RiocomposerTheme) => void): Disposable;
  };
  layout: LayoutApi;
  host: HostChannel;
  fs: UiFileSystem;
  shell: ShellApi;
  agent: AgentClient;
  /** The tabs of the agent panel. */
  agentChats: AgentChatsApi;
  /** What the agent panel is about, depending on the view and what the user chose to chat about. */
  agentPrompts: AgentPromptsApi;
  /** The agent's requests for the user's approval, shown above the chat input. */
  approvals: ApprovalsApi;
  /** The catalog of every prompt. */
  prompts: PromptsApi;
  storage: StorageApi;
  app: { info(): Promise<AppInfo> };
  dialogs: DialogsApi;
  notify(message: string, level?: "info" | "error"): void;
  /** Opens a URL in the user's browser. */
  openExternal(url: string): Promise<void>;
};

export type UiExtension = {
  /**
   * Called when the extension loads (and on every hot reload). Everything
   * registered through `ctx` is disposed automatically on unload; return
   * extra disposables for anything else (timers, listeners).
   */
  activate(
    ctx: UiContext,
    // biome-ignore lint/suspicious/noConfusingVoidType: activate() may simply return nothing
  ): void | Disposable[] | Promise<void | Disposable[]>;
};

export const defineUiExtension = (extension: UiExtension): UiExtension =>
  extension;

export const defineWidget = <TState>(
  widget: WidgetDefinition<TState>,
): WidgetDefinition<TState> => widget;

export const defineView = (view: ViewDefinition): ViewDefinition => view;
