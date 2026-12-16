import {
  Button,
  cn,
  ModalProvider,
  ToastContainer,
  ToastProvider,
  useModal,
} from "@riocomposer/ui";
import { useEffect, useState } from "react";
import { useLayout, useViews, useWorkbench } from "../WorkbenchContext";
import { AgentPanel } from "./AgentPanel";
import { Dock } from "./Dock";
import { Launcher } from "./Launcher";
import { Overlays } from "./Overlays";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";

const DialogBridge = () => {
  const { workbench } = useWorkbench();
  const modal = useModal();
  workbench.dialogs.bind(modal);
  return null;
};

/** Shown while the active view's extension is still loading, or after it went away. */
const MissingView = () => {
  const { workbench } = useWorkbench();
  const first = workbench.views.getVisible()[0];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
      <p className="text-sm">This view is not available.</p>
      {first && (
        <Button onClick={() => workbench.layout.showView(first.id)}>
          Go to {first.title}
        </Button>
      )}
    </div>
  );
};

const Shell = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const views = useViews();
  const activeId = layout.activeViewId;
  const activeExists = views.some((view) => view.id === activeId);
  const active = layout.views[activeId];

  // A view gets its state from its template the first time it is shown, and
  // a newer template when it has one and the user never rearranged the view.
  useEffect(() => {
    if (activeExists) workbench.layout.ensureView(activeId);
  }, [workbench, activeId, activeExists]);

  // Views stay mounted once visited, so switching never restarts their widgets.
  const [visited, setVisited] = useState<string[]>([]);
  useEffect(() => {
    setVisited((ids) => (ids.includes(activeId) ? ids : [...ids, activeId]));
  }, [activeId]);
  const mounted = visited.filter((id) => layout.views[id]);

  useEffect(() => {
    const focused = active?.focusedBlockId;
    const element = focused
      ? document.querySelector(`[data-block-id="${focused}"]`)
      : null;
    workbench.contextKeys.set("activeView", activeId);
    workbench.contextKeys.set("focusedBlock", focused);
    workbench.contextKeys.set(
      "focusedWidget",
      element?.getAttribute("data-widget-id") ?? undefined,
    );
  }, [workbench, activeId, active?.focusedBlockId]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <Launcher />
        <main className="relative min-w-0 flex-1">
          {mounted.map((id) => {
            const view = layout.views[id];
            return (
              view && (
                <div
                  key={id}
                  className={cn(
                    "absolute inset-0",
                    id !== activeId && "hidden",
                  )}
                >
                  <Dock view={view} />
                </div>
              )
            );
          })}
          {!activeExists && <MissingView />}
        </main>
        <AgentPanel />
      </div>
      <StatusBar />
      <Overlays />
    </div>
  );
};

export const App = () => (
  <ToastProvider>
    <ModalProvider>
      <DialogBridge />
      <Shell />
    </ModalProvider>
    <ToastContainer />
  </ToastProvider>
);
