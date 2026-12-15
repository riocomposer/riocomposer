import type { BlockNode } from "@riocomposer/sdk";
import { Button, ButtonBar, cn } from "@riocomposer/ui";
import { Maximize2, Minimize2, PackageX, X } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode, useCallback } from "react";
import type { RegisteredWidget } from "../WidgetRegistry";
import { useWidgetsVersion, useWorkbench } from "../WorkbenchContext";
import { useDockDragContext, useIsDraggingBlock } from "./dockDrag";

export type BlockProps = {
  block: BlockNode;
  focused: boolean;
  maximized?: boolean;
};

export const Block = ({ block, focused, maximized }: BlockProps) => {
  const { workbench } = useWorkbench();
  useWidgetsVersion();
  const widget = workbench.widgets.get(block.widgetId);
  const Icon = widget?.icon ?? PackageX;
  const title = block.title ?? widget?.title ?? block.widgetId;
  const drag = useDockDragContext();
  const dragging = useIsDraggingBlock(block.id);

  const setState = useCallback(
    (state: unknown) => workbench.layout.setBlockState(block.id, state),
    [workbench, block.id],
  );
  const setTitle = useCallback(
    (value: string | undefined) =>
      workbench.layout.setBlockTitle(block.id, value),
    [workbench, block.id],
  );

  return (
    <section
      data-block-id={block.id}
      data-widget-id={block.widgetId}
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card text-card-foreground transition-opacity",
        dragging && "opacity-40",
      )}
      onMouseDownCapture={() => workbench.layout.focusBlock(block.id)}
      onFocusCapture={() => workbench.layout.focusBlock(block.id)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the header is a pointer drag handle and double-click maximizes; its buttons are the keyboard route */}
      <header
        className={cn(
          "flex h-8 shrink-0 select-none items-center gap-2 border-b pr-1.5 pl-3 text-xs",
          drag?.startDrag && "cursor-grab transition-colors hover:bg-muted/30",
        )}
        onPointerDown={(event) =>
          drag?.startDrag?.(event, { blockId: block.id, title, icon: Icon })
        }
        onDoubleClick={(event) => {
          if (!(event.target as Element).closest("button")) {
            workbench.layout.toggleMaximize(block.id);
          }
        }}
      >
        <Icon size={13} className="shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          {title}
        </span>
        <Button
          size="icon"
          className="size-5"
          title={maximized ? "Restore" : "Maximize"}
          onClick={() => workbench.layout.toggleMaximize(block.id)}
        >
          {maximized ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
        </Button>
        <Button
          size="icon"
          className="size-5"
          title="Close"
          onClick={() => workbench.layout.closeBlock(block.id)}
        >
          <X size={13} />
        </Button>
      </header>
      <div className="selectable relative min-h-0 flex-1">
        {widget ? (
          <WidgetErrorBoundary
            key={registrationKey(widget)}
            widget={widget}
            blockId={block.id}
          >
            <widget.component
              blockId={block.id}
              state={block.state ?? widget.defaultState}
              setState={setState}
              setTitle={setTitle}
              isFocused={focused}
              ctx={widget.ctx}
            />
          </WidgetErrorBoundary>
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-sm text-muted-foreground">
            <PackageX size={28} />
            <p>
              Widget <code className="text-foreground">{block.widgetId}</code>{" "}
              is not available.
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

const registrations = new WeakMap<RegisteredWidget, number>();
let registrationCounter = 0;
/** A new key per registration, so a hot reload remounts the widget and clears errors. */
const registrationKey = (widget: RegisteredWidget): number => {
  let key = registrations.get(widget);
  if (key === undefined) {
    key = registrationCounter++;
    registrations.set(widget, key);
  }
  return key;
};

type BoundaryProps = {
  widget: RegisteredWidget;
  blockId: string;
  children: ReactNode;
};
type BoundaryState = { error?: Error };

export class WidgetErrorBoundary extends Component<
  BoundaryProps,
  BoundaryState
> {
  state: BoundaryState = {};

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(
      `Widget ${this.props.widget.id} crashed:`,
      error,
      info.componentStack,
    );
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { widget } = this.props;
    return (
      <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-sm">
        <p className="font-medium text-destructive">{widget.title} crashed</p>
        <pre className="whitespace-pre-wrap rounded-md bg-muted p-3 font-mono text-xs">
          {error.stack ?? error.message}
        </pre>
        <ButtonBar alignment="left">
          <Button onClick={() => this.setState({ error: undefined })}>
            Retry
          </Button>
        </ButtonBar>
      </div>
    );
  }
}
