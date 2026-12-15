import { Component, type ErrorInfo, type ReactNode } from "react";
import type { RegisteredStatusItem } from "../StatusBarRegistry";
import { useStatusBarVersion, useWorkbench } from "../WorkbenchContext";

type ItemBoundaryProps = { id: string; children: ReactNode };

/** A status item that throws must not take the whole bar, or the app, down with it. */
class ItemBoundary extends Component<ItemBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Status bar item "${this.props.id}" failed:`, error, info);
  }

  render() {
    return this.state.failed ? (
      <span
        className="px-2 text-destructive text-xs"
        title={`${this.props.id} failed; see the console`}
      >
        ⚠
      </span>
    ) : (
      this.props.children
    );
  }
}

const Items = ({ items }: { items: RegisteredStatusItem[] }) => (
  <div className="flex min-w-0 items-center">
    {items.map(({ id, component: Item, ctx }) => (
      <ItemBoundary key={id} id={id}>
        <Item ctx={ctx} />
      </ItemBoundary>
    ))}
  </div>
);

/** The strip under the whole app. It takes no space when nothing has registered an item. */
export const StatusBar = () => {
  const { workbench } = useWorkbench();
  useStatusBarVersion();
  const left = workbench.statusBar.getAll("left");
  const right = workbench.statusBar.getAll("right");
  if (left.length + right.length === 0) return null;
  return (
    <footer
      className="flex h-6 shrink-0 items-center justify-between gap-4 border-t bg-card px-1 text-muted-foreground text-xs"
      data-testid="status-bar"
    >
      <Items items={left} />
      <Items items={right} />
    </footer>
  );
};
