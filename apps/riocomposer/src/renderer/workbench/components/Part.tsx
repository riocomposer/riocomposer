import type { PartId, Tab, WidgetAction } from "@riocomposer/sdk";
import {
  ActivityIndicator,
  Button,
  ButtonBar,
  cn,
  type IconComponent,
  showToast,
} from "@riocomposer/ui";
import {
  Maximize2,
  Minimize2,
  PackageX,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import { useState } from "react";
import { iconByName } from "../viewIcons";
import { CHAT_WIDGET_ID, chatIdOf } from "../Workbench";
import {
  useAgentChats,
  useLayout,
  useWidgetsVersion,
  useWorkbench,
} from "../WorkbenchContext";
import { widgetLook } from "../widgetLook";
import { DropHighlight, useTabDrag } from "./tabDrag";
import { WidgetHost } from "./WidgetHost";

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** A button in a part's header: it only runs a command. */
export const ActionButton = ({ action }: { action: WidgetAction }) => {
  const { workbench } = useWorkbench();
  const [running, setRunning] = useState(false);
  const Icon: IconComponent | undefined =
    typeof action.icon === "string" ? iconByName(action.icon) : action.icon;
  return (
    <Button
      size="icon"
      className="size-6"
      data-no-drag
      title={action.title}
      isLoading={running}
      disabled={!workbench.commands.has(action.command)}
      onClick={() => {
        setRunning(true);
        workbench.commands
          .execute(action.command, action.args)
          .catch((error) => showToast(errorText(error), "error"))
          .finally(() => setRunning(false));
      }}
    >
      {Icon ? <Icon size={14} /> : action.title}
    </Button>
  );
};

/** How a tab is labelled: its widget's look, or the conversation's title for an agent chat. */
export const useTabLabel = () => {
  const { workbench } = useWorkbench();
  useWidgetsVersion();
  const chats = useAgentChats();
  return (tab: Tab) => {
    const look = widgetLook(
      workbench.widgets.get(tab.widgetId),
      tab.widgetId,
      workbench.settings.views,
    );
    if (tab.widgetId === CHAT_WIDGET_ID) {
      const chat = chats.find((c) => c.id === chatIdOf(tab.state));
      return {
        ...look,
        title: chat?.title ?? look.title,
        running: chat?.running ?? false,
      };
    }
    return { ...look, title: tab.title ?? look.title, running: false };
  };
};

const TabButton = ({
  part,
  tab,
  index,
  active,
}: {
  part: PartId;
  tab: Tab;
  index: number;
  active: boolean;
}) => {
  const { workbench } = useWorkbench();
  const drag = useTabDrag();
  const label = useTabLabel()(tab);
  const Icon = label.icon ?? PackageX;
  return (
    <div
      data-tab-index={index}
      className={cn(
        "group flex h-6 max-w-44 shrink-0 cursor-pointer select-none items-center rounded-md pr-1 pl-2",
        active
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:bg-muted/60",
        drag.dragging?.tabId === tab.id && "opacity-40",
      )}
      title={
        label.description
          ? `${label.title} — ${label.description}`
          : label.title
      }
      role="tab"
      aria-label={label.title}
      aria-selected={active}
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ")
          workbench.layout.focusTab(tab.id);
      }}
      onPointerDown={(e) =>
        drag.start(e, { tabId: tab.id, title: label.title, icon: Icon })
      }
      onAuxClick={(e) => {
        if (e.button === 1) workbench.layout.closeTab(tab.id);
      }}
      onDoubleClick={() => workbench.layout.toggleMaximize(part)}
    >
      {label.running ? (
        <ActivityIndicator size="xs" />
      ) : (
        <Icon size={12} className="shrink-0" />
      )}
      <span className="ml-1.5 min-w-0 truncate">{label.title}</span>
      {tab.widgetId !== CHAT_WIDGET_ID && (
        <button
          type="button"
          data-no-drag
          aria-label={`Close ${label.title}`}
          className={cn(
            "ml-1 cursor-pointer rounded p-0.5 hover:bg-background focus-visible:opacity-100",
            active ? "opacity-60" : "opacity-0 group-hover:opacity-100",
          )}
          onClick={() => workbench.layout.closeTab(tab.id)}
        >
          <X size={11} />
        </button>
      )}
    </div>
  );
};

const EmptyPart = ({ part }: { part: PartId }) => {
  const { workbench } = useWorkbench();
  if (part !== "center")
    return (
      <p className="p-4 text-center text-muted-foreground text-xs">
        Drag a tab here to keep it in this part.
      </p>
    );
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
      <p className="text-sm">Nothing is open here.</p>
      <ButtonBar alignment="center">
        <Button onClick={() => workbench.commands.execute("layout.addWidget")}>
          <Plus /> Add widget…
        </Button>
        <Button onClick={() => workbench.commands.execute("layout.reset")}>
          <RotateCcw /> Reset layout
        </Button>
      </ButtonBar>
    </div>
  );
};

export type PartViewProps = { part: PartId };

/**
 * One of the four parts: a strip of tabs (the left part's are the left bar's
 * icons instead), the active widget's actions, and every tab's widget, kept
 * mounted so switching tabs never restarts them.
 */
export const PartView = ({ part }: PartViewProps) => {
  const { workbench } = useWorkbench();
  const layout = useLayout();
  const label = useTabLabel();
  const { tabs, activeTabId } = layout.parts[part];
  const active = tabs.find((t) => t.id === activeTabId);
  const actions = active
    ? (workbench.widgets.get(active.widgetId)?.actions ?? [])
    : [];
  const maximized = layout.maximized === part;

  return (
    <section
      data-drop-part={part}
      data-part={part}
      className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground"
      onMouseDownCapture={() => active && workbench.layout.noteFocus(active.id)}
    >
      <DropHighlight part={part} />
      <header className="flex h-8 shrink-0 items-center gap-1 border-b pr-1.5 pl-1.5 text-xs">
        {part === "left" ? (
          <span className="min-w-0 flex-1 truncate pl-1.5 font-medium text-muted-foreground uppercase tracking-wide">
            {active ? label(active).title : ""}
          </span>
        ) : (
          <div
            role="tablist"
            className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
          >
            {tabs.map((tab, index) => (
              <TabButton
                key={tab.id}
                part={part}
                tab={tab}
                index={index}
                active={tab.id === activeTabId}
              />
            ))}
          </div>
        )}
        {actions.map((action) => (
          <ActionButton
            key={`${action.command}:${action.title}`}
            action={action}
          />
        ))}
        {part === "right" && (
          <Button
            size="icon"
            className="size-6"
            title="New session (⇧⌘J)"
            disabled={workbench.agentChats.list()[0]?.running}
            onClick={() =>
              workbench.commands
                .execute("agent.newChat")
                .catch((error) => showToast(errorText(error), "error"))
            }
          >
            <Plus size={13} />
          </Button>
        )}
        {part !== "left" && (
          <Button
            size="icon"
            className="size-6"
            title={maximized ? "Restore" : "Maximize"}
            onClick={() => workbench.layout.toggleMaximize(part)}
          >
            {maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
          </Button>
        )}
        {part !== "center" && (
          <Button
            size="icon"
            className="size-6"
            title="Hide"
            onClick={() => workbench.layout.setPartVisible(part, false)}
          >
            <X size={13} />
          </Button>
        )}
      </header>
      <div className="selectable relative min-h-0 flex-1">
        {tabs.length === 0 && <EmptyPart part={part} />}
        {tabs.map((tab) => (
          <div
            key={tab.id}
            data-tab-id={tab.id}
            data-widget-id={tab.widgetId}
            className={cn(
              "absolute inset-0",
              tab.id !== activeTabId && "hidden",
            )}
          >
            <WidgetHost tab={tab} focused={layout.focusedTabId === tab.id} />
          </div>
        ))}
      </div>
    </section>
  );
};
