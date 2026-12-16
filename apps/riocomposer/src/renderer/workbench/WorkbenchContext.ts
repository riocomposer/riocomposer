import type { AgentChatTab, Layout } from "@riocomposer/sdk";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { ExtensionLoader } from "./ExtensionLoader";
import type { Workbench } from "./Workbench";

export type WorkbenchContextValue = {
  workbench: Workbench;
  loader: ExtensionLoader;
};

export const WorkbenchContext = createContext<WorkbenchContextValue | null>(
  null,
);

export const useWorkbench = (): WorkbenchContextValue => {
  const value = useContext(WorkbenchContext);
  if (!value)
    throw new Error("useWorkbench must be used inside <WorkbenchContext>");
  return value;
};

export const useLayout = (): Layout => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.layout.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.layout.get(),
  );
};

/** Re-renders whenever widgets are registered or unregistered. */
export const useWidgetsVersion = (): number => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.widgets.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.widgets.getVersion(),
  );
};

/** Re-renders whenever status bar items are registered or unregistered. */
export const useStatusBarVersion = (): number => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.statusBar.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.statusBar.getVersion(),
  );
};

/** Re-renders whenever overlays are registered or unregistered. */
export const useOverlaysVersion = (): number => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.overlays.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.overlays.getVersion(),
  );
};

/** The agent panel's chat tabs; re-renders when one opens, closes, activates or starts or stops working. */
export const useAgentChats = (): AgentChatTab[] => {
  const { workbench } = useWorkbench();
  useSyncExternalStore(
    (onChange) => {
      const d = workbench.agentChats.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.agentChats.getVersion(),
  );
  return workbench.agentChats.list();
};
