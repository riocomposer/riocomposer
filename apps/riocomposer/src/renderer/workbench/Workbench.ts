import type { Caller, CommandSummary } from "@riocomposer/core";
import type {
  AgentClient,
  AppInfo,
  Layout,
  PromptInfo,
  UiFileSystem,
} from "@riocomposer/sdk";
import {
  CommandRegistry,
  ContextKeyService,
  Emitter,
  KeybindingRegistry,
  showToast,
  ThemeRegistry,
} from "@riocomposer/ui";
import type { HostConnection, Settings } from "../../common/host-contract";
import { createAgentClient, createFileSystemClient } from "../host/clients";
import type { ActivityTracker } from "./ActivityTracker";
import { AgentChatsState } from "./AgentChatsState";
import { AgentPromptsState } from "./AgentPromptsState";
import { ApprovalService } from "./ApprovalService";
import { DialogService } from "./DialogService";
import { LayoutService } from "./layout/LayoutService";
import {
  addTab,
  createTab,
  emptyLayout,
  isValidLayout,
  removeTab,
  visibleWidgets,
} from "./layout/layoutModel";
import { OverlayRegistry } from "./OverlayRegistry";
import { StatusBarRegistry } from "./StatusBarRegistry";
import { WidgetRegistry } from "./WidgetRegistry";

/** The widget every agent chat tab shows. */
export const CHAT_WIDGET_ID = "riocomposer.chat";

type ChatTabState = { chatId: string };
export const chatIdOf = (state: unknown): string | undefined =>
  (state as ChatTabState | undefined)?.chatId;

/** Every renderer-side service, created once at startup. */
export class Workbench {
  readonly commands = new CommandRegistry();
  readonly contextKeys = new ContextKeyService();
  readonly keybindings: KeybindingRegistry;
  readonly themes: ThemeRegistry;
  readonly widgets = new WidgetRegistry();
  readonly statusBar = new StatusBarRegistry();
  readonly overlays = new OverlayRegistry();
  readonly agentChats: AgentChatsState;
  readonly dialogs = new DialogService();
  readonly approvals = new ApprovalService();
  /** What the screen is still catching up on; screenshots and tests wait for it (ADR 0029). */
  readonly activity: ActivityTracker;
  readonly layout: LayoutService;
  readonly agentPrompts: AgentPromptsState;
  readonly fs: UiFileSystem;
  readonly agent: AgentClient;
  /** Every prompt that exists, as the host lists them; refreshed when they change. */
  catalog: PromptInfo[];
  private readonly catalogChanged = new Emitter<void>();
  readonly onDidChangeCatalog = this.catalogChanged.event;
  /** Which extension contributed each command, for listings. */
  readonly commandOwners = new Map<string, string>();

  private readonly runningChats = new Set<string>();
  private agentWork: { dispose(): void } | undefined;

  private constructor(
    readonly connection: HostConnection,
    activity: ActivityTracker,
    readonly appInfo: AppInfo,
    public settings: Settings,
    layout: Layout,
    prompts: PromptInfo[],
    hostCommands: CommandSummary[],
  ) {
    this.catalog = prompts;
    this.activity = activity;
    this.keybindings = new KeybindingRegistry({
      commands: this.commands,
      contextKeys: this.contextKeys,
      onError: (error, binding) =>
        showToast(
          `${binding.command}: ${error instanceof Error ? error.message : error}`,
          "error",
        ),
    });
    this.themes = new ThemeRegistry({ defaultThemeId: settings.theme });
    this.layout = new LayoutService(layout, {
      save: (value) => void connection.invoke("layout.save", value),
      defaultPartOf: (widgetId) => this.widgets.get(widgetId)?.defaultPart,
      beforeClose: (tab) => {
        if (tab.widgetId !== CHAT_WIDGET_ID) return true;
        const chatId = chatIdOf(tab.state);
        if (!chatId || this.agentChats.list().length <= 1) return false;
        this.agentChats.close(chatId);
        return true;
      },
    });
    this.agentPrompts = new AgentPromptsState(
      () => visibleWidgets(this.layout.get()),
      {
        isSystem: (id) =>
          this.catalog.find((p) => p.id === id)?.placement === "system",
        render: (id, values) => connection.invoke("prompts.render", id, values),
      },
    );
    connection.on("prompts.changed", () => {
      void connection.invoke("prompts.list").then((list) => {
        this.catalog = list;
        this.agentPrompts.screenChanged();
        this.catalogChanged.fire();
      });
    });
    this.layout.onDidChange(() => {
      this.agentPrompts.screenChanged();
      this.followChatTab();
    });
    this.agentPrompts.show({
      id: "riocomposer",
      label: "Riocomposer",
      promptId: "agent.base",
      values: { riocomposer_home: appInfo.riocomposerHome },
    });
    this.syncViewPrompts(settings.views);
    this.fs = createFileSystemClient(connection, appInfo.home);
    this.agent = createAgentClient(connection);
    this.agentChats = new AgentChatsState({
      open: (chatId, options) =>
        void connection.invoke("agent.open", chatId, options),
      close: (chatId) => {
        void connection.invoke("agent.close", chatId);
        this.agentPrompts.forget(chatId);
      },
    });
    this.syncChatTabs();
    this.agentChats.onDidChange(() => this.syncChatTabs());
    this.widgets.onDidChange(() => this.placeWidgets());
    const runHost = (id: string, args: unknown, caller: Caller) =>
      connection.invoke("commands.run", id, args, caller);
    this.commands.mirrorHost(hostCommands, runHost);
    connection.on("commands.hostChanged", (list) =>
      this.commands.mirrorHost(list, runHost),
    );
    this.approvals.onDidChange(() => this.syncAgentWork());
    connection.on("agent.event", ({ chatId, event }) => {
      if (event.type !== "state") return;
      const running = event.state.status === "running";
      this.agentChats.setRunning(chatId, running);
      if (running) this.runningChats.add(chatId);
      else this.runningChats.delete(chatId);
      this.syncAgentWork();
    });

    connection.on("settings.changed", (value) => {
      const viewsChanged = value.views !== this.settings.views;
      this.settings = value;
      if (viewsChanged) {
        this.syncViewPrompts(value.views);
        this.placeWidgets();
      }
      if (
        value.theme !== this.themes.active.id &&
        this.themes.get(value.theme)
      ) {
        this.themes.setActive(value.theme);
      }
    });
    connection.on("layout.changedOnDisk", (value) => {
      if (isValidLayout(value)) this.layout.replace(value);
    });
  }

  /** A running agent is work in progress, unless it is waiting for the person to answer a card. */
  private syncAgentWork(): void {
    const working =
      this.runningChats.size > 0 && this.approvals.list().length === 0;
    if (working && !this.agentWork)
      this.agentWork = this.activity.begin(
        `agent ${[...this.runningChats].join(", ")}`,
      );
    else if (!working) {
      this.agentWork?.dispose();
      this.agentWork = undefined;
    }
  }

  /** Puts newly registered widgets in their default parts, once. */
  placeWidgets(): void {
    this.layout.placeDefaults(
      this.widgets.getAll(),
      new Set(this.settings.views?.hidden ?? []),
    );
  }

  /** Back to the default arrangement. */
  resetLayout(): void {
    this.layout.reset(
      this.widgets.getAll(),
      new Set(this.settings.views?.hidden ?? []),
    );
    this.syncChatTabs();
  }

  private shownChat: string | undefined;

  /**
   * Every conversation has a tab, and only they do. A new or newly activated
   * conversation's tab is shown; it opens in the part holding the other chats.
   */
  private syncChatTabs(): void {
    const chats = this.agentChats.list();
    const ids = new Set(chats.map((c) => c.id));
    let layout = this.layout.get();
    const tabs = Object.values(layout.parts)
      .flatMap((p) => p.tabs)
      .filter((t) => t.widgetId === CHAT_WIDGET_ID);
    for (const tab of tabs) {
      const chatId = chatIdOf(tab.state);
      if (!chatId || !ids.has(chatId)) layout = removeTab(layout, tab.id);
    }
    const home =
      (Object.keys(layout.parts) as (keyof typeof layout.parts)[]).find(
        (part) =>
          layout.parts[part].tabs.some((t) => t.widgetId === CHAT_WIDGET_ID),
      ) ?? "right";
    for (const chat of chats) {
      if (tabs.some((t) => chatIdOf(t.state) === chat.id)) continue;
      layout = addTab(
        layout,
        home,
        createTab(CHAT_WIDGET_ID, { chatId: chat.id }),
        {
          activate:
            this.shownChat !== undefined &&
            chat.id === this.agentChats.activeId(),
        },
      );
    }
    this.layout.apply(layout);
    const active = this.agentChats.activeId();
    if (this.shownChat !== undefined && this.shownChat !== active) {
      const tab = this.chatTab(active);
      if (tab) this.layout.focusTab(tab);
    }
    this.shownChat = active;
  }

  /** Shows a conversation's tab and focuses it, so its input takes the keyboard. */
  focusChat(chatId = this.agentChats.activeId()): void {
    const tab = this.chatTab(chatId);
    if (tab) this.layout.focusTab(tab);
  }

  /** The tab of a conversation. */
  chatTab(chatId: string): string | undefined {
    return Object.values(this.layout.get().parts)
      .flatMap((p) => p.tabs)
      .find(
        (t) => t.widgetId === CHAT_WIDGET_ID && chatIdOf(t.state) === chatId,
      )?.id;
  }

  /** Focusing a chat tab makes its conversation the active one. */
  private followChatTab(): void {
    const focused = this.layout.focusedTabId;
    const tab = focused
      ? Object.values(this.layout.get().parts)
          .flatMap((p) => p.tabs)
          .find((t) => t.id === focused)
      : undefined;
    const chatId =
      tab?.widgetId === CHAT_WIDGET_ID ? chatIdOf(tab.state) : undefined;
    if (chatId && chatId !== this.agentChats.activeId()) {
      this.shownChat = chatId;
      this.agentChats.activate(chatId);
    }
  }

  private viewPrompts: { dispose(): void }[] = [];

  /** Each widget's `agentPrompt` in settings.json becomes a system prompt pinned to that widget. */
  private syncViewPrompts(views: Settings["views"]): void {
    for (const pin of this.viewPrompts) pin.dispose();
    this.viewPrompts = Object.entries(views?.overrides ?? {}).flatMap(
      ([viewId, override]) =>
        override.agentPrompt?.trim()
          ? [
              this.agentPrompts.pin(viewId, {
                id: "settings-prompt",
                label: "Your instructions",
                promptId: `settings.view.${viewId}`,
              }),
            ]
          : [],
    );
  }

  static async create(
    connection: HostConnection,
    activity: ActivityTracker,
  ): Promise<Workbench> {
    const [appInfo, settings, stored, prompts, hostCommands] =
      await Promise.all([
        connection.invoke("app.info"),
        connection.invoke("settings.get"),
        connection.invoke("layout.load"),
        connection.invoke("prompts.list"),
        connection.invoke("commands.host"),
      ]);
    return new Workbench(
      connection,
      activity,
      appInfo,
      settings,
      isValidLayout(stored) ? stored : emptyLayout(),
      prompts,
      hostCommands,
    );
  }
}
