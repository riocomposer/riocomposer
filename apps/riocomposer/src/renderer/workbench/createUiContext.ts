import type { ExtensionInfo, UiContext } from "@riocomposer/sdk";
import { type DisposableStore, showToast, toDisposable } from "@riocomposer/ui";
import { withPrompts } from "../../common/agentPrompts";
import type { Workbench } from "./Workbench";

/**
 * Builds the API one built-in part of Riocomposer sees. Everything it registers
 * goes into its `store`, so disposing the store removes all of it.
 */
export const createUiContext = (
  workbench: Workbench,
  extension: Pick<ExtensionInfo, "id" | "displayName" | "path">,
  store: DisposableStore,
): UiContext => {
  const { connection, layout, views } = workbench;
  const ctx: UiContext = {
    extension,
    paths: {
      home: workbench.appInfo.home,
      riocomposerHome: workbench.appInfo.riocomposerHome,
    },
    views: {
      register: (view) => store.add(views.register(view, extension.id)),
      getAll: () => views.getAll(),
      active: () => views.get(layout.activeViewId),
      show: (id) => layout.showView(id),
      onDidChange: (listener) => store.add(views.onDidChange(listener)),
    },
    statusBar: {
      register: (item) => {
        return store.add(workbench.statusBar.register(item, extension.id, ctx));
      },
      getAll: () => workbench.statusBar.getAll(),
    },
    overlays: {
      register: (overlay) =>
        store.add(workbench.overlays.register(overlay, extension.id, ctx)),
      getAll: () => workbench.overlays.getAll(),
    },
    widgets: {
      register: (widget) => {
        return store.add(workbench.widgets.register(widget, extension.id, ctx));
      },
      getAll: () => workbench.widgets.getAll(),
    },
    commands: {
      register: (command) => {
        workbench.commandOwners.set(command.id, extension.id);
        return store.add(workbench.commands.register(command));
      },
      execute: (id, args) => workbench.commands.execute(id, args),
      getAll: () => workbench.commands.getAll(),
    },
    keybindings: {
      register: (binding) => store.add(workbench.keybindings.register(binding)),
    },
    themes: {
      register: (theme) => store.add(workbench.themes.register(theme)),
      getAll: () => workbench.themes.getAll(),
      active: () => workbench.themes.active,
      setActive: (id) => workbench.themes.setActive(id),
      onDidChange: (listener) =>
        store.add(workbench.themes.onDidChange(listener)),
    },
    layout: {
      get: () => layout.get(),
      onDidChange: (listener) => store.add(layout.onDidChange(listener)),
      focusBlock: (blockId) => layout.focusBlock(blockId),
      setBlockState: (blockId, state) => layout.setBlockState(blockId, state),
      openWidget: (widgetId, options) => layout.openWidget(widgetId, options),
      closeBlock: (blockId) => layout.closeBlock(blockId),
    },
    host: {
      call: (method, ...args) =>
        connection.invoke(
          "extensions.call",
          extension.id,
          method,
          args,
        ) as never,
      on: (event, listener) =>
        store.add(
          toDisposable(
            connection.on("extensions.event", (e) => {
              if (e.extensionId === extension.id && e.event === event) {
                listener(e.payload as never);
              }
            }),
          ),
        ),
    },
    fs: workbench.fs,
    shell: {
      openPath: (path) => connection.invoke("shell.openPath", path),
      showItemInFolder: (path) =>
        connection.invoke("shell.showItemInFolder", path),
      quickLook: (path) => connection.invoke("shell.quickLook", path),
    },
    agent: {
      listModels: () => workbench.agent.listModels(),
      chat: (chatId) => ({
        ...workbench.agent.chat(chatId),
        onEvent: (listener) =>
          store.add(workbench.agent.chat(chatId).onEvent(listener)),
      }),
    },
    agentChats: {
      open: (options) => {
        const id = workbench.agentChats.open(options?.title, options?.message);
        workbench.agentPanel.focus();
        return id;
      },
      takeInitialMessage: (chatId) =>
        workbench.agentChats.takeInitialMessage(chatId),
      close: (chatId) => workbench.agentChats.close(chatId),
      activate: (chatId) => workbench.agentChats.activate(chatId),
      activeId: () => workbench.agentChats.activeId(),
      list: () => workbench.agentChats.list(),
      onDidChange: (listener) =>
        store.add(workbench.agentChats.onDidChange(listener)),
    },
    approvals: {
      list: () => workbench.approvals.list(),
      onDidChange: (listener) =>
        store.add(workbench.approvals.onDidChange(listener)),
      resolve: (id, accepted) => workbench.approvals.resolve(id, accepted),
      cancelAll: () => workbench.approvals.cancelAll(),
    },
    agentPrompts: {
      attach: (prompt, question) => {
        const chatId = workbench.agentChats.open(prompt.label, question);
        workbench.agentPrompts.attach(chatId, prompt);
        workbench.agentPanel.focus();
      },
      pinToView: (viewId, prompt) =>
        store.add(workbench.agentPrompts.pin(viewId, prompt)),
      chat: (chatId) => ({
        list: () => workbench.agentPrompts.chips(chatId),
        read: (id) => workbench.agentPrompts.read(chatId, id),
        remove: (id) => workbench.agentPrompts.remove(chatId, id),
        onDidChange: (listener) =>
          store.add(workbench.agentPrompts.onDidChange(listener)),
        compose: async (text) => {
          const { prompts, system, commit } =
            await workbench.agentPrompts.prepare(chatId);
          await connection.invoke("agent.setSystemSections", chatId, system);
          return { text: withPrompts(text, prompts), commit };
        },
        reset: () => workbench.agentPrompts.sessionChanged(chatId),
      }),
    },
    prompts: {
      list: () => connection.invoke("prompts.list"),
      render: (id, values) => connection.invoke("prompts.render", id, values),
      register: (definition) => {
        void connection.invoke("prompts.register", definition, extension.id);
        return store.add(
          toDisposable(() => {
            void connection.invoke(
              "prompts.unregister",
              definition.id,
              extension.id,
            );
          }),
        );
      },
      onDidChange: (listener) =>
        store.add(workbench.onDidChangeCatalog(listener)),
    },
    storage: {
      get: async (key) =>
        (await connection.invoke("storage.get", extension.id, key)) as never,
      set: (key, value) =>
        connection.invoke("storage.set", extension.id, key, value),
    },
    app: { info: async () => workbench.appInfo },
    dialogs: {
      confirm: (title, message) => workbench.dialogs.confirm(title, message),
      input: (title, options) => workbench.dialogs.input(title, options),
      select: (title, options) => workbench.dialogs.select(title, options),
      pickPath: (options) => connection.invoke("dialogs.pickPath", options),
      pick: async (placeholder, items) => {
        const picked = await workbench.dialogs.pick(placeholder, items);
        return (
          picked && {
            id: picked.id,
            label: picked.label,
            subtitle: picked.subtitle,
          }
        );
      },
    },
    notify: (message, level = "info") =>
      void showToast(message, level === "error" ? "error" : "default"),
    openExternal: (url) => connection.invoke("app.openExternal", url),
  };
  return ctx;
};
