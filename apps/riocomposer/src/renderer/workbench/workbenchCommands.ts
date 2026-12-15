import type { Placement } from "@riocomposer/sdk";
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
  PanelRight,
  Plus,
  RotateCcw,
  Sparkles,
  SquarePlus,
  X,
} from "lucide-react";
import {
  allBlocks,
  type DockSide,
  type DropTarget,
} from "./layout/layoutModel";
import { createQuickPickModal } from "./quickPick";
import type { Workbench } from "./Workbench";

const DEFAULT_KEYBINDINGS: Keybinding[] = [
  { key: "meta+k", command: "workbench.commandPalette" },
  { key: "meta+shift+p", command: "workbench.commandPalette" },
  { key: "meta+shift+enter", command: "layout.toggleMaximize" },
  { key: "meta+w", command: "layout.closeBlock" },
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

  /** Shows the view `offset` places away from the active one among visible views, wrapping around. */
  const showRelativeView = (offset: number) => {
    const visible = workbench.views.getVisible();
    if (visible.length === 0) return;
    const index = visible.findIndex((v) => v.id === layout.activeViewId);
    const next = visible[(index + offset + visible.length) % visible.length];
    if (next) layout.showView(next.id);
  };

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
      title: "Show View…",
      category: "View",
      description:
        "Switches to a view. Ids come from workbench.getState (for example riocomposer.home, riocomposer.settings).",
      args: {
        type: "object",
        properties: {
          viewId: { type: "string" },
          index: {
            type: "number",
            description: "Position among the visible views, from 0.",
          },
        },
      },
      icon: LayoutPanelLeft,
      execute: async (args?: { viewId?: string; index?: number }) => {
        const visible = workbench.views.getVisible();
        const id =
          args?.viewId ??
          (args?.index !== undefined ? visible[args.index]?.id : undefined) ??
          (
            await dialogs.pick(
              "Show view…",
              visible.map((v) => ({
                id: v.id,
                label: v.title,
                subtitle: v.description ?? v.id,
                icon: v.icon,
              })),
            )
          )?.id;
        if (id) layout.showView(id);
      },
    }),
    register({
      id: "views.next",
      title: "Next View",
      category: "View",
      execute: () => showRelativeView(1),
    }),
    register({
      id: "views.previous",
      title: "Previous View",
      category: "View",
      execute: () => showRelativeView(-1),
    }),
    register({
      id: "workbench.openSettings",
      title: "Open Settings",
      category: "Preferences",
      execute: () => layout.showView("riocomposer.settings"),
    }),
    register({
      id: "workbench.reload",
      title: "Reload Window",
      category: "Developer",
      icon: RotateCcw,
      execute: () => window.location.reload(),
    }),
    register({
      id: "layout.toggleMaximize",
      title: "Toggle Maximize Block",
      category: "Layout",
      description:
        "Maximizes a block of the current view, or restores it. Defaults to the focused block.",
      args: {
        type: "object",
        properties: { blockId: { type: "string" } },
      },
      icon: Maximize2,
      execute: (args?: { blockId?: string }) =>
        layout.toggleMaximize(args?.blockId),
    }),
    register({
      id: "layout.listWidgets",
      title: "List Widgets",
      category: "Layout",
      hidden: true,
      description:
        "Every widget that can be added to a view, with its id, title and description.",
      execute: () =>
        workbench.widgets.getAll().map((w) => ({
          id: w.id,
          title: w.title,
          description: w.description,
        })),
    }),
    register({
      id: "layout.addWidget",
      title: "Add Widget…",
      category: "Layout",
      description:
        "Adds a block showing a widget to a view (the active one by default), beside the focused block. Widget ids come from layout.listWidgets. Without a widgetId the user picks one. Returns the new block's id.",
      args: {
        type: "object",
        properties: {
          widgetId: { type: "string" },
          viewId: { type: "string", description: "Default: the active view." },
          placement: {
            type: "string",
            enum: ["right", "below", "left", "above", "replace"],
            description: 'Relative to the focused block. Default: "right".',
          },
          relativeTo: {
            type: "string",
            description:
              "A block id to place it beside instead of the focused one.",
          },
          title: { type: "string" },
        },
      },
      icon: SquarePlus,
      execute: async (args?: {
        widgetId?: string;
        viewId?: string;
        placement?: Placement;
        relativeTo?: string;
        title?: string;
      }) => {
        const widgetId =
          args?.widgetId ??
          (
            await dialogs.pick(
              "Add a widget…",
              workbench.widgets.getAll().map((w) => ({
                id: w.id,
                label: w.title,
                subtitle: w.description ?? w.id,
                icon: w.icon,
              })),
            )
          )?.id;
        if (!widgetId) return undefined;
        if (!workbench.widgets.get(widgetId)) {
          throw new Error(
            `No widget "${widgetId}"; layout.listWidgets lists them.`,
          );
        }
        if (args?.viewId) layout.ensureView(args.viewId);
        const blockId = layout.openWidget(widgetId, {
          viewId: args?.viewId,
          placement: args?.placement,
          relativeTo: args?.relativeTo,
          title: args?.title,
        });
        return { blockId };
      },
    }),
    register({
      id: "layout.closeBlock",
      title: "Close Block",
      category: "Layout",
      description:
        "Closes a block of the current view. Defaults to the focused block.",
      args: {
        type: "object",
        properties: { blockId: { type: "string" } },
      },
      icon: X,
      execute: (args?: { blockId?: string }) =>
        layout.closeBlock(args?.blockId),
    }),
    register({
      id: "layout.moveBlock",
      title: "Move Block",
      category: "Layout",
      hidden: true,
      description:
        'Moves a block within its view, as dragging its header does. Give "toBlockId" and "zone" (left, right, above, below, or center to swap the two), or "edge" (left, right, above, below) to dock it along that edge of the whole view.',
      args: {
        type: "object",
        properties: {
          blockId: { type: "string" },
          toBlockId: { type: "string" },
          zone: {
            type: "string",
            enum: ["left", "right", "above", "below", "center"],
          },
          edge: { type: "string", enum: ["left", "right", "above", "below"] },
        },
        required: ["blockId"],
      },
      icon: Move,
      execute: (args: {
        blockId: string;
        toBlockId?: string;
        zone?: DockSide | "center";
        edge?: DockSide;
      }) => {
        const target: DropTarget | undefined = args.edge
          ? { kind: "edge", side: args.edge }
          : args.toBlockId
            ? {
                kind: "block",
                blockId: args.toBlockId,
                zone: args.zone ?? "center",
              }
            : undefined;
        if (!target) throw new Error('Give "toBlockId" or "edge".');
        layout.moveBlock(args.blockId, target);
      },
    }),
    register({
      id: "layout.resetView",
      title: "Reset View Layout",
      category: "Layout",
      description:
        "Puts a view (the active one by default) back to its starting widgets, discarding what was added, closed or moved.",
      args: {
        type: "object",
        properties: { viewId: { type: "string" } },
      },
      icon: RotateCcw,
      execute: (args?: { viewId?: string }) => layout.resetView(args?.viewId),
    }),
    register({
      id: "layout.focusBlock",
      title: "Focus Block",
      category: "Layout",
      hidden: true,
      description: "Focuses a block of the current view.",
      args: {
        type: "object",
        properties: { blockId: { type: "string" } },
        required: ["blockId"],
      },
      execute: (args: { blockId: string }) => layout.focusBlock(args.blockId),
    }),
    register({
      id: "workbench.getState",
      title: "Get Workbench State",
      category: "Workbench",
      hidden: true,
      description:
        "What is on screen: the views and which is active, the blocks of the active view (with their ids), whether the agent panel is open, and the theme.",
      execute: () => {
        const view = layout.activeView;
        const blocks = allBlocks(view?.root ?? null);
        return {
          activeViewId: layout.activeViewId,
          views: workbench.views.getAll().map((v) => ({
            id: v.id,
            title: v.title,
            description: v.description,
            hidden: v.hidden,
          })),
          blocks: blocks.map((b) => ({
            id: b.id,
            widgetId: b.widgetId,
            title: workbench.widgets.get(b.widgetId)?.title ?? b.widgetId,
            focused: b.id === view?.focusedBlockId,
            maximized: b.id === view?.maximizedBlockId,
          })),
          agentPanelOpen: workbench.agentPanel.get().open,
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
      title: "Focus Next Block",
      category: "Layout",
      execute: () => layout.focusRelative(1),
    }),
    register({
      id: "layout.focusPrevious",
      title: "Focus Previous Block",
      category: "Layout",
      execute: () => layout.focusRelative(-1),
    }),
    register({
      id: "agent.focusChat",
      title: "Focus Agent Chat",
      category: "Agent",
      icon: Sparkles,
      execute: () => {
        const chat = allBlocks(layout.activeView?.root ?? null).find(
          (b) => b.widgetId === "riocomposer.chat",
        );
        if (chat) layout.focusBlock(chat.id);
        else workbench.agentPanel.focus();
      },
    }),
    register({
      id: "agent.newChat",
      title: "New Agent Chat",
      category: "Agent",
      icon: Plus,
      description:
        "Opens a new tab in the agent panel with its own conversation. Chats run in parallel. Returns the new chat's id.",
      args: {
        type: "object",
        properties: {
          title: { type: "string", description: "Name of the tab." },
        },
      },
      execute: (args?: { title?: string }) => {
        const chatId = workbench.agentChats.open(args?.title);
        workbench.agentPanel.focus();
        return { chatId };
      },
    }),
    register({
      id: "agent.closeChat",
      title: "Close Agent Chat",
      category: "Agent",
      description:
        "Closes a tab of the agent panel (the one showing by default) and ends its conversation. The last tab stays.",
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
      title: "Toggle Agent Panel",
      category: "View",
      icon: PanelRight,
      execute: () => workbench.agentPanel.toggle(),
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
