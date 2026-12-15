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
import { AgentChatsState } from "./AgentChatsState";
import { AgentPanelState } from "./AgentPanelState";
import { AgentPromptsState } from "./AgentPromptsState";
import { ApprovalService } from "./ApprovalService";
import { DialogService } from "./DialogService";
import { LayoutService } from "./layout/LayoutService";
import { emptyLayout, isValidLayout } from "./layout/layoutModel";
import { OverlayRegistry } from "./OverlayRegistry";
import { StatusBarRegistry } from "./StatusBarRegistry";
import { ViewRegistry } from "./ViewRegistry";
import { iconByName } from "./viewIcons";
import { WidgetRegistry } from "./WidgetRegistry";

/** The view shown on first start. */
export const DEFAULT_VIEW_ID = "riocomposer.home";

/** Every renderer-side service, created once at startup. */
export class Workbench {
  readonly commands = new CommandRegistry();
  readonly contextKeys = new ContextKeyService();
  readonly keybindings: KeybindingRegistry;
  readonly themes: ThemeRegistry;
  readonly widgets = new WidgetRegistry();
  readonly statusBar = new StatusBarRegistry();
  readonly overlays = new OverlayRegistry();
  readonly agentPanel = new AgentPanelState();
  readonly agentChats: AgentChatsState;
  readonly views = new ViewRegistry(iconByName);
  readonly dialogs = new DialogService();
  readonly approvals = new ApprovalService();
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

  private constructor(
    readonly connection: HostConnection,
    readonly appInfo: AppInfo,
    public settings: Settings,
    layout: Layout,
    prompts: PromptInfo[],
  ) {
    this.catalog = prompts;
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
    this.views.setSettings(settings.views);
    this.layout = new LayoutService(layout, {
      save: (value) => void connection.invoke("layout.save", value),
      templateOf: (viewId) => this.views.get(viewId)?.layout,
    });
    this.agentPrompts = new AgentPromptsState(() => this.layout.activeViewId, {
      isSystem: (id) =>
        this.catalog.find((p) => p.id === id)?.placement === "system",
      render: (id, values) => connection.invoke("prompts.render", id, values),
    });
    connection.on("prompts.changed", () => {
      void connection.invoke("prompts.list").then((list) => {
        this.catalog = list;
        this.agentPrompts.viewChanged();
        this.catalogChanged.fire();
      });
    });
    this.layout.onDidChange(() => this.agentPrompts.viewChanged());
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
    connection.on("agent.event", ({ chatId, event }) => {
      if (event.type === "state")
        this.agentChats.setRunning(chatId, event.state.status === "running");
    });

    connection.on("settings.changed", (value) => {
      if (value.views !== this.settings.views) {
        this.views.setSettings(value.views);
        this.syncViewPrompts(value.views);
      }
      this.settings = value;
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

  private viewPrompts: { dispose(): void }[] = [];

  /** Each view's `agentPrompt` in settings.json becomes a system prompt pinned to that view. */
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

  static async create(connection: HostConnection): Promise<Workbench> {
    const [appInfo, settings, stored, prompts] = await Promise.all([
      connection.invoke("app.info"),
      connection.invoke("settings.get"),
      connection.invoke("layout.load"),
      connection.invoke("prompts.list"),
    ]);
    return new Workbench(
      connection,
      appInfo,
      settings,
      isValidLayout(stored) ? stored : emptyLayout(DEFAULT_VIEW_ID),
      prompts,
    );
  }
}
