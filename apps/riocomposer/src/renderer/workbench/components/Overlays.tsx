import { Component, type ErrorInfo, type ReactNode } from "react";
import { useOverlaysVersion, useWorkbench } from "../WorkbenchContext";

/** An overlay that throws must not take the app down with it. */
class OverlayBoundary extends Component<
  { id: string; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`Overlay "${this.props.id}" failed:`, error, info);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Floating boxes in the bottom-left corner, above every view and below dialogs. */
export const Overlays = () => {
  const { workbench } = useWorkbench();
  useOverlaysVersion();
  const overlays = workbench.overlays.getAll();
  if (overlays.length === 0) return null;
  return (
    <div className="pointer-events-none fixed bottom-9 left-16 z-40 flex max-h-[70vh] w-80 flex-col justify-end gap-2">
      {overlays.map(({ id, component: Overlay, ctx }) => (
        <OverlayBoundary key={id} id={id}>
          <Overlay ctx={ctx} />
        </OverlayBoundary>
      ))}
    </div>
  );
};
