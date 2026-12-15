import {
  ActivityIndicator,
  Button,
  cn,
  HorizontalResizeHandle,
} from "@riocomposer/ui";
import { MessageSquare, PanelRightClose, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  useAgentChats,
  useAgentPanel,
  useWidgetsVersion,
  useWorkbench,
} from "../WorkbenchContext";
import { WidgetErrorBoundary } from "./Block";

export const AGENT_WIDGET_ID = "riocomposer.chat";
const PANEL_BLOCK_ID = "panel.agent";
const chatBlockId = (chatId: string) => `${PANEL_BLOCK_ID}.${chatId}`;

/**
 * The agent beside every view. It is not part of any view's layout: no view
 * can move, split or close it. Each tab is its own conversation, kept in the
 * host, so several can work at once; every tab stays mounted so what was
 * typed in it is still there when you come back.
 */
export const AgentPanel = () => {
  const { workbench } = useWorkbench();
  useWidgetsVersion();
  const { open, width, focusTick } = useAgentPanel();
  const tabs = useAgentChats();
  const activeId = workbench.agentChats.activeId();
  const widget = workbench.widgets.get(AGENT_WIDGET_ID);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (focusTick === 0) return;
    setFocused(true);
    const timer = setTimeout(() => setFocused(false), 150);
    return () => clearTimeout(timer);
  }, [focusTick]);

  const startResize = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = workbench.agentPanel.get().width;
      const move = (next: MouseEvent) =>
        workbench.agentPanel.setWidth(startWidth + (startX - next.clientX));
      const stop = () => {
        window.removeEventListener("mousemove", move);
        window.removeEventListener("mouseup", stop);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
      window.addEventListener("mousemove", move);
      window.addEventListener("mouseup", stop);
    },
    [workbench],
  );

  if (!open || !widget) return null;
  return (
    <aside
      className="relative flex min-h-0 shrink-0 pr-1.5 pb-1.5"
      style={{ width }}
      data-testid="agent-panel"
    >
      <div className="absolute inset-y-0 -left-1.5 w-1.5">
        <HorizontalResizeHandle align="left" onMouseDown={startResize} />
      </div>
      <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground">
        <header className="flex h-8 shrink-0 select-none items-center gap-1 border-b pr-1.5 pl-2 text-xs">
          <div
            role="tablist"
            className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
          >
            {tabs.map((tab) => (
              <div
                key={tab.id}
                className={cn(
                  "group flex h-6 max-w-40 shrink-0 items-center rounded-md pr-1",
                  tab.id === activeId
                    ? "bg-muted text-foreground"
                    : "text-muted-foreground hover:bg-muted/60",
                )}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab.id === activeId}
                  className="flex h-full min-w-0 cursor-pointer items-center gap-1 pl-2"
                  onClick={() => workbench.agentChats.activate(tab.id)}
                  onAuxClick={(event) => {
                    if (event.button === 1) workbench.agentChats.close(tab.id);
                  }}
                >
                  {tab.running ? (
                    <ActivityIndicator size="xs" />
                  ) : (
                    <MessageSquare size={12} className="shrink-0" />
                  )}
                  <span className="min-w-0 truncate">{tab.title}</span>
                </button>
                {tabs.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Close ${tab.title}`}
                    className="ml-1 cursor-pointer rounded p-0.5 opacity-0 hover:bg-background focus-visible:opacity-100 group-hover:opacity-100"
                    onClick={() => workbench.agentChats.close(tab.id)}
                  >
                    <X size={11} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <Button
            size="icon"
            className="size-5"
            title="New chat (⇧⌘J)"
            onClick={() => {
              workbench.agentChats.open();
              workbench.agentPanel.focus();
            }}
          >
            <Plus size={13} />
          </Button>
          <Button
            size="icon"
            className="size-5"
            title="Hide the agent panel (⌘J)"
            onClick={() => workbench.agentPanel.setOpen(false)}
          >
            <PanelRightClose size={13} />
          </Button>
        </header>
        <div className="selectable relative min-h-0 flex-1">
          {tabs.map((tab) => (
            <div
              key={tab.id}
              className={cn(
                "absolute inset-0",
                tab.id !== activeId && "hidden",
              )}
            >
              <WidgetErrorBoundary
                widget={widget}
                blockId={chatBlockId(tab.id)}
              >
                <widget.component
                  blockId={chatBlockId(tab.id)}
                  state={{ chatId: tab.id }}
                  setState={() => {}}
                  setTitle={() => {}}
                  isFocused={focused && tab.id === activeId}
                  ctx={widget.ctx}
                />
              </WidgetErrorBoundary>
            </div>
          ))}
        </div>
      </section>
    </aside>
  );
};
