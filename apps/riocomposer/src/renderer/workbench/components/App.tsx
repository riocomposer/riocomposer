import type { PartId } from "@riocomposer/sdk";
import {
  cn,
  ModalProvider,
  ToastContainer,
  ToastProvider,
  useModal,
} from "@riocomposer/ui";
import { useEffect } from "react";
import { isPartShown } from "../layout/layoutModel";
import { useLayout, useWorkbench } from "../WorkbenchContext";
import { ActivityBar } from "./ActivityBar";
import { AgentApprovals } from "./AgentApprovals";
import { Overlays } from "./Overlays";
import { PartView } from "./Part";
import { Sash } from "./Sash";
import { StatusBar } from "./StatusBar";
import { TopBar } from "./TopBar";
import { TabDragProvider } from "./tabDrag";

const DialogBridge = () => {
  const { workbench } = useWorkbench();
  const modal = useModal();
  workbench.dialogs.bind(modal);
  return null;
};

const sideMax = () => Math.round(window.innerWidth * 0.6);
const bottomMax = () => Math.round(window.innerHeight * 0.75);

const Shell = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const { parts, maximized } = layout;
  const shown = (part: PartId) => isPartShown(layout, part);
  const fill = (part: PartId) => maximized === part;

  useEffect(() => {
    const focused = layout.focusedTabId;
    const widget = focused
      ? Object.values(layout.parts)
          .flatMap((p) => p.tabs)
          .find((t) => t.id === focused)?.widgetId
      : undefined;
    workbench.contextKeys.set("focusedTab", focused);
    workbench.contextKeys.set("focusedWidget", widget);
  }, [workbench, layout]);

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <TopBar />
      <TabDragProvider>
        <div className="flex min-h-0 flex-1 gap-1.5 pr-1.5 pb-1.5">
          <ActivityBar />
          <div
            className={cn(
              "relative min-w-0 shrink-0",
              !shown("left") && "hidden",
              fill("left") && "flex-1",
            )}
            style={fill("left") ? undefined : { width: parts.left.size }}
          >
            <PartView part="left" />
            <Sash
              edge="right"
              size={parts.left.size}
              onResize={(size) =>
                workbench.layout.setPartSize("left", Math.min(size, sideMax()))
              }
            />
          </div>
          <div
            className={cn(
              "flex min-w-0 flex-1 flex-col gap-1.5",
              !shown("center") && !shown("bottom") && "hidden",
            )}
          >
            <div className={cn("min-h-0 flex-1", !shown("center") && "hidden")}>
              <PartView part="center" />
            </div>
            <div
              className={cn(
                "relative min-h-0 shrink-0",
                !shown("bottom") && "hidden",
                fill("bottom") && "flex-1",
              )}
              style={fill("bottom") ? undefined : { height: parts.bottom.size }}
            >
              <Sash
                edge="top"
                size={parts.bottom.size}
                onResize={(size) =>
                  workbench.layout.setPartSize(
                    "bottom",
                    Math.min(size, bottomMax()),
                  )
                }
              />
              <PartView part="bottom" />
            </div>
          </div>
          <div
            className={cn(
              "relative min-w-0 shrink-0",
              !shown("right") && "hidden",
              fill("right") && "flex-1",
            )}
            style={fill("right") ? undefined : { width: parts.right.size }}
          >
            <Sash
              edge="left"
              size={parts.right.size}
              onResize={(size) =>
                workbench.layout.setPartSize("right", Math.min(size, sideMax()))
              }
            />
            <PartView part="right" />
          </div>
        </div>
      </TabDragProvider>
      <StatusBar />
      <Overlays />
      <AgentApprovals />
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
