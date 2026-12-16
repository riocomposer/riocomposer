import type { PartId } from "@riocomposer/sdk";
import { cn, type IconComponent } from "@riocomposer/ui";
import {
  createContext,
  type ReactNode,
  useContext,
  useRef,
  useState,
} from "react";
import { useWorkbench } from "../WorkbenchContext";

type DragItem = { tabId: string; title: string; icon?: IconComponent };
export type DropTarget = { part: PartId; index?: number };
type Dragging = DragItem & { x: number; y: number; target?: DropTarget };

type TabDragApi = {
  /** Call from a tab's pointerdown: a click focuses the tab, a drag moves it. */
  start: (event: React.PointerEvent, item: DragItem) => void;
  dragging?: Dragging;
};

const TabDragContext = createContext<TabDragApi | null>(null);

export const useTabDrag = (): TabDragApi => {
  const value = useContext(TabDragContext);
  if (!value)
    throw new Error("useTabDrag must be used inside <TabDragProvider>");
  return value;
};

/**
 * Where the pointer would drop a tab: a part (`data-drop-part`), and before
 * which of its tabs (`data-tab-index`, laid out along `data-tab-axis`).
 * Pointer events and hit-testing, not HTML drag and drop, because Monaco and
 * iframes swallow native drag events.
 */
const targetAt = (x: number, y: number): DropTarget | undefined => {
  const element = document.elementFromPoint(x, y);
  const partElement = element?.closest<HTMLElement>("[data-drop-part]");
  if (!partElement) return undefined;
  const part = partElement.dataset.dropPart as PartId;
  const tabElement = element?.closest<HTMLElement>("[data-tab-index]");
  if (!tabElement || !partElement.contains(tabElement)) return { part };
  const rect = tabElement.getBoundingClientRect();
  const vertical = tabElement.dataset.tabAxis === "y";
  const before = vertical
    ? y < rect.top + rect.height / 2
    : x < rect.left + rect.width / 2;
  const index = Number(tabElement.dataset.tabIndex);
  return { part, index: before ? index : index + 1 };
};

export const TabDragProvider = ({ children }: { children: ReactNode }) => {
  const { workbench } = useWorkbench();
  const [dragging, setDragging] = useState<Dragging>();
  const current = useRef<Dragging>(undefined);

  const start = (event: React.PointerEvent, item: DragItem) => {
    if (
      event.button !== 0 ||
      (event.target as Element).closest("button[data-no-drag]")
    )
      return;
    const x0 = event.clientX;
    const y0 = event.clientY;
    let moved = false;
    const move = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - x0, e.clientY - y0) < 5) return;
      moved = true;
      document.body.style.cursor = "grabbing";
      current.current = {
        ...item,
        x: e.clientX,
        y: e.clientY,
        target: targetAt(e.clientX, e.clientY),
      };
      setDragging(current.current);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      document.body.style.cursor = "";
      const target = current.current?.target;
      current.current = undefined;
      setDragging(undefined);
      if (!moved) workbench.layout.focusTab(item.tabId);
      else if (target)
        workbench.layout.moveTab(item.tabId, target.part, target.index);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  return (
    <TabDragContext.Provider value={{ start, dragging }}>
      {children}
      {dragging && (
        <div
          className="pointer-events-none fixed z-50 flex items-center gap-1.5 rounded-md border bg-card px-2 py-1 text-xs shadow-lg"
          style={{ left: dragging.x + 12, top: dragging.y + 8 }}
        >
          {dragging.icon && <dragging.icon size={12} />}
          {dragging.title}
        </div>
      )}
    </TabDragContext.Provider>
  );
};

/** The highlight over a part a dragged tab would land in. */
export const DropHighlight = ({ part }: { part: PartId }) => {
  const { dragging } = useTabDrag();
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-0 z-20 rounded-lg border-2 border-info/70 bg-info/10 transition-opacity",
        dragging?.target?.part === part ? "opacity-100" : "opacity-0",
      )}
    />
  );
};
