import { cn } from "@riocomposer/ui";
import { LayoutDashboard, Settings } from "lucide-react";
import { useLayout, useWorkbench } from "../WorkbenchContext";
import { byUserOrder } from "../widgetLook";
import { useTabLabel } from "./Part";
import { useTabDrag } from "./tabDrag";

/**
 * The left bar, as in VS Code: its icons are the left part's tabs. Clicking
 * one shows it there; clicking the one showing hides the side bar. Settings,
 * at the bottom, opens in the center instead.
 */
export const ActivityBar = () => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const label = useTabLabel();
  const drag = useTabDrag();
  const left = layout.parts.left;
  const shown =
    left.visible && (!layout.maximized || layout.maximized === "left");
  const tabs = byUserOrder(
    left.tabs,
    (t) => t.widgetId,
    workbench.settings.views,
  );

  return (
    <nav
      data-drop-part="left"
      className="flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto pb-2"
    >
      {tabs.map((tab) => {
        const look = label(tab);
        const Icon = look.icon ?? LayoutDashboard;
        const active = shown && tab.id === left.activeTabId;
        const index = left.tabs.indexOf(tab);
        return (
          <button
            key={tab.id}
            type="button"
            data-tab-index={index}
            data-tab-axis="y"
            title={
              look.description
                ? `${look.title} — ${look.description}`
                : look.title
            }
            aria-label={look.title}
            aria-current={active ? "page" : undefined}
            // Decided on press: by the click, pressing an icon has already made it the active one.
            onPointerDown={(e) => {
              if (active && e.button === 0)
                workbench.layout.setPartVisible("left", false);
              else
                drag.start(e, { tabId: tab.id, title: look.title, icon: Icon });
            }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              if (active) workbench.layout.setPartVisible("left", false);
              else workbench.layout.focusTab(tab.id);
            }}
            className={cn(
              "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md",
              active
                ? "bg-secondary text-secondary-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
              drag.dragging?.tabId === tab.id && "opacity-40",
            )}
          >
            <Icon size={20} />
          </button>
        );
      })}
      <div className="flex-1" />
      <button
        type="button"
        title="Settings (⌘,)"
        aria-label="Settings"
        onClick={() => workbench.commands.execute("workbench.openSettings")}
        className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        <Settings size={20} />
      </button>
    </nav>
  );
};
