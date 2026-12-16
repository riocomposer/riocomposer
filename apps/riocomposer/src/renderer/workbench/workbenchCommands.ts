import { PART_IDS, type PartId } from "@riocomposer/sdk";
import {
  commandMenuItems,
  type Disposable,
  type Keybinding,
} from "@riocomposer/ui";
import {
  Command,
  LayoutPanelLeft,
  Maximize2,
  Move,
  Palette,
  PanelBottom,
  PanelLeft,
  PanelRight,
  Plus,
  RotateCcw,
  Settings,
  Sparkles,
  SquarePlus,
  X,
} from "lucide-react";
import { findTab, isPartShown } from "./layout/layoutModel";
import { createQuickPickModal } from "./quickPick";
import type { Workbench } from "./Workbench";
import { CHAT_WIDGET_ID, chatIdOf } from "./Workbench";
import { byUserOrder } from "./widgetLook";

const DEFAULT_KEYBINDINGS: Keybinding[] = [
  { key: "meta+k", command: "workbench.commandPalette" },
  { key: "meta+shift+p", command: "workbench.commandPalette" },
  { key: "meta+shift+enter", command: "layout.toggleMaximize" },
  { key: "meta+w", command: "layout.closeTab" },
  { key: "meta+t", command: "layout.addWidget" },
  { key: "meta+]", command: "layout.focusNext" },
  { key: "meta+[", command: "layout.focusPrevious" },
  { key: "meta+shift+]", command: "views.next" },
  { key: "meta+shift+[", command: "views.previous" },
  ...Array.from({ length: 9 }, (_, i) => ({
    key: `meta+${i + 1}`,
    command: "views.show",
    args: { index: i },
  })),
  { key: "meta+l", command: "agent.focusChat" },
  { key: "meta+j", command: "workbench.toggleAgentPanel" },
  { key: "meta+b", command: "layout.togglePart", args: { part: "left" } },
  { key: "meta+alt+j", command: "layout.togglePart", args: { part: "bottom" } },
  { key: "meta+shift+j", command: "agent.newChat" },
  { key: "meta+,", command: "workbench.openSettings" },
];

/** The shell's own commands. Extensions contribute theirs through UiContext. */
export const registerWorkbenchCommands = (
  workbench: Workbench,
): Disposable[] => {
  const { commands, layout, dialogs } = workbench;
  const quickPick = createQuickPickModal(workbench);
  const own = (id: string) => workbench.commandOwners.set(id, "workbench");

  /** The left bar's entries, in the order it shows them. */
  const leftTabs = () =>
    byUserOrder(
      layout.get().parts.left.tabs,
      (t) => t.widgetId,
      workbench.settings.views,
    );

  /** Shows the left bar entry `offset` places from the one showing, wrapping around. */
  const showRelativeView = (offset: number) => {
    const tabs = leftTabs();
    if (tabs.length === 0) return;
    const index = tabs.findIndex(
      (t) => t.id === layout.get().parts.left.activeTabId,
    );
    const next = tabs[(index + offset + tabs.length) % tabs.length];
    if (next) layout.focusTab(next.id);
  };

  const partArg = {
    type: "string",
    enum: [...PART_IDS],
    description:
      "left (the side bar the left bar's icons switch), center, bottom (the panel) or right (the agent's side bar).",
  };
  const titleOf = (widgetId: string) =>
    workbench.widgets.get(widgetId)?.title ?? widgetId;

  const register: typeof commands.register = (command) => {
    own(command.id);
    return commands.register(command);
  };

  const disposables = [
    register({
      id: "workbench.commandPalette",
      title: "Show All Commands",
      category: "Workbench",
      icon: Command,
      execute: () =>
        quickPick(
          "Type a command…",
          commandMenuItems({
            commands,
            keybindings: workbench.keybindings,
            onRun: (id) => {
              dialogs.modals.closeModal();
              commands.execute(id).catch((error) => console.error(error));
            },
          }),
        ),
    }),
    register({
      id: "workbench.setTheme",
      title: "Color Theme…",
      category: "Preferences",
      description: "Changes the color theme and remembers it.",
      args: {
        type: "object",
        properties: {
          themeId: { type: "string", description: "A theme id; omit to pick." },
        },
      },
      icon: Palette,
      execute: async (args?: { themeId?: string }) => {
        const { themes } = workbench;
        const save = (id: string) => {
          themes.setActive(id);
          if (workbench.settings.theme !== id) {
            void workbench.connection.invoke("settings.setTheme", id);
          }
        };
        if (args?.themeId) return save(args.themeId);
        const original = themes.active.id;
        const choice = await dialogs.pick(
          "Select a color theme",
          themes
            .getAll()
            .map((t) => ({ id: t.id, label: t.name, subtitle: t.type })),
          (item) => themes.setActive(item.id),
        );
        if (choice) save(choice.id);
        else themes.setActive(original);
      },
    }),
    register({
      id: "views.show",
      title: "Show View in Side Bar…",
      category: "View",
      description:
        "Shows one of the left bar's views in the side bar, as clicking its icon does. Give its widgetId or its position from 0; without either the user picks.",
      args: {
        type: "object",
        properties: {
          widgetId: { type: "string" },
          index: {
            type: "number",
            description: "Position in the left bar, from 0.",
          },
        },
      },
      icon: LayoutPanelLeft,
      execute: async (args?: { widgetId?: string; index?: number }) => {
        const tabs = leftTabs();
        const tabId =
          (args?.widgetId
            ? tabs.find((t) => t.widgetId === args.widgetId)?.id
            : args?.index !== undefined
              ? tabs[args.index]?.id
              : undefined) ??
          (
            await dialogs.pick(
              "Show view…",
              tabs.map((t) => ({
                id: t.id,
                label: titleOf(t.widgetId),
                subtitle: t.widgetId,
                icon: workbench.widgets.get(t.widgetId)?.icon,
              })),
            )
          )?.id;
        if (tabId) layout.focusTab(tabId);
        else if (args?.widgetId)
          layout.openWidget(args.widgetId, { part: "left" });
      },
    }),
    register({
      id: "views.next",
      title: "Next View in Side Bar",
      category: "View",
      execute: () => showRelativeView(1),
    }),
    register({
      id: "views.previous",
      title: "Previous View in Side Bar",
      category: "View",
      execute: () => showRelativeView(-1),
    }),
    register({
      id: "workbench.openSettings",
      title: "Open Settings",
      category: "Preferences",
      description: "Opens settings.json in a tab in the center.",
      icon: Settings,
      execute: () => {
        layout.openWidget("riocomposer.settings", { part: "center" });
      },
    }),
    register({
      id: "workbench.reload",
      title: "Reload Window",
      category: "Developer",
      icon: RotateCcw,
      execute: () => window.location.reload(),
    }),
    register({
      id: "layout.togglePart",
      title: "Toggle Part…",
      category: "Layout",
      description:
        "Shows or hides a part of the window. The center is always shown.",
      args: {
        type: "object",
        properties: {
          part: partArg,
          visible: {
            type: "boolean",
            description: "Default: the opposite of now.",
          },
        },
        required: ["part"],
      },
      icon: PanelLeft,
      execute: (args: { part: PartId; visible?: boolean }) =>
        layout.setPartVisible(
          args.part,
          args.visible ?? !isPartShown(layout.get(), args.part),
        ),
    }),
    register({
      id: "layout.toggleSideBar",
      title: "Toggle Side Bar",
      category: "Layout",
      icon: PanelLeft,
      execute: () => layout.togglePart("left"),
    }),
    register({
      id: "layout.togglePanel",
      title: "Toggle Bottom Panel",
      category: "Layout",
      icon: PanelBottom,
      execute: () => layout.togglePart("bottom"),
    }),
    register({
      id: "layout.toggleMaximize",
      title: "Toggle Maximize Part",
      category: "Layout",
      description:
        "Makes a part fill the window, or restores it. Defaults to the part holding the focused tab.",
      args: { type: "object", properties: { part: partArg } },
      icon: Maximize2,
      execute: (args?: { part?: PartId }) => layout.toggleMaximize(args?.part),
    }),
    register({
      id: "layout.listWidgets",
      title: "List Widgets",
      category: "Layout",
      hidden: true,
      description:
        "Every widget that can be opened, with its id, title, description and the part it starts in.",
      execute: () =>
        workbench.widgets.getAll().map((w) => ({
          id: w.id,
          title: w.title,
          description: w.description,
          defaultPart: w.defaultPart,
        })),
    }),
    register({
      id: "layout.addWidget",
      title: "Add Widget…",
      category: "Layout",
      description:
        "Shows a widget in a tab: reveals its tab if it is open, else opens one in the given part (default: the widget's own part, else the center). Widget ids come from layout.listWidgets. Without a widgetId the user picks one. Returns the tab's id.",
      args: {
        type: "object",
        properties: {
          widgetId: { type: "string" },
          part: partArg,
          title: { type: "string" },
          newTab: {
            type: "boolean",
            description: "Open another tab even if one is open.",
          },
        },
      },
      icon: SquarePlus,
      execute: async (args?: {
        widgetId?: string;
        part?: PartId;
        title?: string;
        newTab?: boolean;
      }) => {
        const widgetId =
          args?.widgetId ??
          (
            await dialogs.pick(
              "Add a widget…",
              workbench.widgets
                .getAll()
                .filter((w) => w.id !== CHAT_WIDGET_ID)
                .map((w) => ({
                  id: w.id,
                  label: w.title,
                  subtitle: w.description ?? w.id,
                  icon: w.icon,
                })),
            )
          )?.id;
        if (!widgetId) return undefined;
        if (!workbench.widgets.get(widgetId))
          throw new Error(
            `No widget "${widgetId}"; layout.listWidgets lists them.`,
          );
        if (widgetId === CHAT_WIDGET_ID)
          return workbench.commands.execute("agent.newChat");
        return {
          tabId: layout.openWidget(widgetId, {
            part: args?.part,
            title: args?.title,
            newTab: args?.newTab,
          }),
        };
      },
    }),
    register({
      id: "layout.closeTab",
      title: "Close Tab",
      category: "Layout",
      description:
        "Closes a tab (the focused one by default). The last agent chat stays.",
      args: { type: "object", properties: { tabId: { type: "string" } } },
      icon: X,
      execute: (args?: { tabId?: string }) => layout.closeTab(args?.tabId),
    }),
    register({
      id: "layout.moveTab",
      title: "Move Tab",
      category: "Layout",
      hidden: true,
      description:
        "Moves a tab to a part, as dragging it does: before the tab at `index` there, or at the end.",
      args: {
        type: "object",
        properties: {
          tabId: { type: "string" },
          part: partArg,
          index: { type: "number" },
        },
        required: ["tabId", "part"],
      },
      icon: Move,
      execute: (args: { tabId: string; part: PartId; index?: number }) => {
        if (!findTab(layout.get(), args.tabId))
          throw new Error(
            `No tab "${args.tabId}"; workbench.getState lists them.`,
          );
        layout.moveTab(args.tabId, args.part, args.index);
      },
    }),
    register({
      id: "layout.focusTab",
      title: "Focus Tab",
      category: "Layout",
      hidden: true,
      description: "Shows a tab and focuses it.",
      args: {
        type: "object",
        properties: { tabId: { type: "string" } },
        required: ["tabId"],
      },
      execute: (args: { tabId: string }) => layout.focusTab(args.tabId),
    }),
    register({
      id: "layout.reset",
      title: "Reset Layout",
      category: "Layout",
      description:
        "Puts every widget back in the part it starts in, discarding what was opened, closed, moved or resized.",
      icon: RotateCcw,
      execute: () => workbench.resetLayout(),
    }),
    register({
      id: "workbench.getState",
      title: "Get Workbench State",
      category: "Workbench",
      hidden: true,
      description:
        "What is on screen: each part (left, center, bottom, right) with whether it is shown and its tabs (ids, widgets, which is active), the focused tab, the agent chats and the theme.",
      execute: () => {
        const current = layout.get();
        return {
          parts: Object.fromEntries(
            PART_IDS.map((part) => [
              part,
              {
                shown: isPartShown(current, part),
                tabs: current.parts[part].tabs.map((t) => ({
                  id: t.id,
                  widgetId: t.widgetId,
                  title: t.title ?? titleOf(t.widgetId),
                  active: t.id === current.parts[part].activeTabId,
                  ...(t.widgetId === CHAT_WIDGET_ID
                    ? { chatId: chatIdOf(t.state) }
                    : {}),
                })),
              },
            ]),
          ),
          focusedTabId: current.focusedTabId,
          maximized: current.maximized,
          agentChats: workbench.agentChats.list().map((tab) => ({
            ...tab,
            active: tab.id === workbench.agentChats.activeId(),
          })),
          theme: workbench.themes.active.id,
        };
      },
    }),
    register({
      id: "layout.focusNext",
      title: "Focus Next Part",
      category: "Layout",
      execute: () => layout.focusRelative(1),
    }),
    register({
      id: "layout.focusPrevious",
      title: "Focus Previous Part",
      category: "Layout",
      execute: () => layout.focusRelative(-1),
    }),
    register({
      id: "agent.focusChat",
      title: "Focus Agent Chat",
      category: "Agent",
      icon: Sparkles,
      execute: () => workbench.focusChat(),
    }),
    register({
      id: "agent.newChat",
      title: "New Agent Chat",
      category: "Agent",
      icon: Plus,
      description:
        "Opens a new chat tab with its own conversation, beside the other chats. Chats run in parallel. Returns the new chat's id.",
      args: {
        type: "object",
        properties: {
          title: { type: "string", description: "Name of the tab." },
        },
      },
      execute: (args?: { title?: string }) => {
        const chatId = workbench.agentChats.open(args?.title);
        workbench.focusChat(chatId);
        return { chatId };
      },
    }),
    register({
      id: "agent.closeChat",
      title: "Close Agent Chat",
      category: "Agent",
      description:
        "Closes an agent chat tab (the one showing by default) and ends its conversation. The last tab stays.",
      args: {
        type: "object",
        properties: { chatId: { type: "string" } },
      },
      execute: (args?: { chatId?: string }) =>
        workbench.agentChats.close(
          args?.chatId ?? workbench.agentChats.activeId(),
        ),
    }),
    register({
      id: "agent.nextChat",
      title: "Next Agent Chat",
      category: "Agent",
      execute: () => {
        const tabs = workbench.agentChats.list();
        const index = tabs.findIndex(
          (tab) => tab.id === workbench.agentChats.activeId(),
        );
        const next = tabs[(index + 1) % tabs.length];
        if (next) workbench.agentChats.activate(next.id);
      },
    }),
    register({
      id: "workbench.toggleAgentPanel",
      title: "Toggle Agent Side Bar",
      category: "View",
      description:
        "Shows or hides the right part, where the agent's chats are.",
      icon: PanelRight,
      execute: () => {
        if (isPartShown(layout.get(), "right"))
          layout.setPartVisible("right", false);
        else workbench.focusChat();
      },
    }),
  ];

  for (const binding of DEFAULT_KEYBINDINGS) {
    disposables.push(workbench.keybindings.register(binding));
  }
  // User keybindings from settings.json are registered last, so they win.
  for (const binding of workbench.settings.keybindings) {
    disposables.push(workbench.keybindings.register(binding));
  }
  return disposables;
};
