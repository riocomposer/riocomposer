import type { AgentChatTab, Layout, ViewInfo } from "@riocomposer/sdk";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { AgentPanelSnapshot } from "./AgentPanelState";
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

/** Every view (hidden ones included) in left-bar order; re-renders when views or their settings change. */
export const useViews = (): ViewInfo[] => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.views.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.views.getAll(),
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

/** Whether the agent panel is open, how wide, and focus requests; re-renders on change. */
export const useAgentPanel = (): AgentPanelSnapshot => {
  const { workbench } = useWorkbench();
  return useSyncExternalStore(
    (onChange) => {
      const d = workbench.agentPanel.onDidChange(onChange);
      return () => d.dispose();
    },
    () => workbench.agentPanel.get(),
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
