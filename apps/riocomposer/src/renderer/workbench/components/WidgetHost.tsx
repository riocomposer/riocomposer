import type { Tab } from "@riocomposer/sdk";
import { Button, ButtonBar } from "@riocomposer/ui";
import { PackageX } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode, useCallback } from "react";
import type { RegisteredWidget } from "../WidgetRegistry";
import { useWidgetsVersion, useWorkbench } from "../WorkbenchContext";

export type WidgetHostProps = { tab: Tab; focused: boolean };

/** One tab's widget, kept inside an error boundary so a crash stays in its tab. */
export const WidgetHost = ({ tab, focused }: WidgetHostProps) => {
  const { workbench } = useWorkbench();
  useWidgetsVersion();
  const widget = workbench.widgets.get(tab.widgetId);
  const setState = useCallback(
    (state: unknown) => workbench.layout.setTabState(tab.id, state),
    [workbench, tab.id],
  );
  const setTitle = useCallback(
    (value: string | undefined) => workbench.layout.setTabTitle(tab.id, value),
    [workbench, tab.id],
  );
  if (!widget)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-muted-foreground text-sm">
        <PackageX size={28} />
        <p>
          Widget <code className="text-foreground">{tab.widgetId}</code> is not
          available.
        </p>
      </div>
    );
  return (
    <WidgetErrorBoundary key={registrationKey(widget)} widget={widget}>
      <widget.component
        tabId={tab.id}
        state={tab.state ?? widget.defaultState}
        setState={setState}
        setTitle={setTitle}
        isFocused={focused}
        ctx={widget.ctx}
      />
    </WidgetErrorBoundary>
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

type BoundaryProps = { widget: RegisteredWidget; children: ReactNode };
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
    return (
      <div className="flex h-full flex-col gap-3 overflow-auto p-4 text-sm">
        <p className="font-medium text-destructive">
          {this.props.widget.title} crashed
        </p>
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
