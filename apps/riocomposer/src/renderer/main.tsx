import { proposeActions, runAsAgent } from "./workbench/agentCommands";
import "./styles.css";
import { commandLabel, PathPickerContext, showToast } from "@riocomposer/ui";
import { createRoot } from "react-dom/client";
import { BUILTIN_EXTENSIONS } from "../builtin-extensions/manifest";
import { builtinUiExtensions } from "../builtin-extensions/ui";
import { createHostConnection, serveRendererRequests } from "./host/connection";
import { App } from "./workbench/components/App";
import { ExtensionLoader } from "./workbench/ExtensionLoader";
import { Workbench } from "./workbench/Workbench";
import { WorkbenchContext } from "./workbench/WorkbenchContext";
import { registerWorkbenchCommands } from "./workbench/workbenchCommands";

const start = async () => {
  const connection = createHostConnection(window.riocomposerHost);
  const workbench = await Workbench.create(connection);
  const loader = new ExtensionLoader(workbench);

  registerWorkbenchCommands(workbench);
  for (const builtin of BUILTIN_EXTENSIONS) {
    const extension = builtinUiExtensions[builtin.id];
    if (extension) await loader.activateBuiltin(builtin, extension);
  }

  window.addEventListener(
    "keydown",
    (event) => {
      if (
        workbench.keybindings.handleKeyDown(event, event.target as HTMLElement)
      ) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    { capture: true },
  );

  serveRendererRequests(connection, {
    "commands.list": () =>
      workbench.commands.getAll().map((c) => ({
        id: c.id,
        title: commandLabel(c),
        category: c.category,
        description: c.description,
        args: c.args,
        owner: workbench.commandOwners.get(c.id),
        approval: c.approval === "agent" || undefined,
      })),
    "commands.execute": (id, args) => runAsAgent(workbench, id, args),
    "approvals.propose": (title, actions) =>
      proposeActions(workbench, title, actions),
    "block.bounds": (blockId) => {
      const element = document.querySelector(`[data-block-id="${blockId}"]`);
      if (!element) return undefined;
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    },
    "dialogs.confirm": (title, message) =>
      workbench.dialogs.confirm(title, message),
    "dialogs.input": (title, options) =>
      workbench.dialogs.input(title, options),
    "dialogs.cancelInput": (dialogId) =>
      workbench.dialogs.cancelInput(dialogId),
    "dialogs.select": (title, options) =>
      workbench.dialogs.select(title, options),
    notify: (message, level) =>
      void showToast(message, level === "error" ? "error" : "default"),
  });

  const root = document.getElementById("root");
  if (!root) throw new Error("Missing #root");
  createRoot(root).render(
    <WorkbenchContext.Provider value={{ workbench, loader }}>
      <PathPickerContext.Provider
        value={{
          pick: (options) => connection.invoke("dialogs.pickPath", options),
          check: (path, options) =>
            connection.invoke("dialogs.checkPath", path, options),
        }}
      >
        <App />
      </PathPickerContext.Provider>
    </WorkbenchContext.Provider>,
  );
};

start().catch((error) => {
  console.error(error);
  document.body.textContent = `Riocomposer failed to start: ${error instanceof Error ? error.message : error}`;
});
