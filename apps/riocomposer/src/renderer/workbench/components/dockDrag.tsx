import type { LayoutNode } from "@riocomposer/sdk";
import type { IconComponent } from "@riocomposer/ui";
import { ArrowLeftRight } from "lucide-react";
import {
  createContext,
  type PointerEvent as ReactPointerEvent,
  useContext,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import {
  type DockSide,
  type DropTarget,
  edgeShare,
  removeBlock,
} from "../layout/layoutModel";

/** Pixels the pointer must travel before a press on a block header becomes a drag. */
const DRAG_THRESHOLD = 4;
/** Width of the band along the dock's outer edges that docks a block across the whole dock. */
const EDGE_BAND = 24;
/** Inner fraction of a block (on each axis) that swaps instead of splitting. */
const CENTER_START = 0.3;
const CENTER_END = 0.7;

export type DragSource = {
  blockId: string;
  title: string;
  icon: IconComponent;
};

type ViewportRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};

export type DragState = {
  source: DragSource;
  x: number;
  y: number;
  target?: DropTarget;
  preview?: ViewportRect;
};

export class DockDragStore {
  private state: DragState | undefined;
  private readonly listeners = new Set<() => void>();

  get = (): DragState | undefined => this.state;

  set(state: DragState | undefined): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

export type DockDragContextValue = {
  store: DockDragStore;
  startDrag?: (
    event: ReactPointerEvent<HTMLElement>,
    source: DragSource,
  ) => void;
};

export const DockDragContext = createContext<DockDragContextValue | null>(null);

export const useDockDragContext = (): DockDragContextValue | null =>
  useContext(DockDragContext);

export const useIsDraggingBlock = (blockId: string): boolean => {
  const context = useDockDragContext();
  return useSyncExternalStore(
    context?.store.subscribe ?? noopSubscribe,
    () => context?.store.get()?.source.blockId === blockId,
  );
};

const noopSubscribe = () => () => {};

type DragDeps = {
  store: DockDragStore;
  surface: HTMLElement;
  root: () => LayoutNode | null;
  drop: (blockId: string, target: DropTarget) => void;
};

/**
 * Starts tracking a press on a block header. Pointer events (not HTML5 drag and
 * drop) because widgets host iframes, xterm and Monaco, which swallow native
 * drag events; a full-window overlay keeps them from seeing the pointer at all
 * while a drag is live, and drop zones are hit-tested from geometry.
 */
export const beginBlockDrag = (
  event: ReactPointerEvent<HTMLElement>,
  source: DragSource,
  deps: DragDeps,
): void => {
  if (event.button !== 0 || !event.isPrimary) return;
  if ((event.target as Element).closest("button, input, a, [data-no-drag]")) {
    return;
  }
  const { store, surface } = deps;
  if (surface.querySelectorAll("[data-block-id]").length < 2) return;

  const handle = event.currentTarget;
  const pointerId = event.pointerId;
  const startX = event.clientX;
  const startY = event.clientY;
  let dragging = false;
  handle.setPointerCapture(pointerId);

  const update = (x: number, y: number) => {
    const previous = store.get();
    const hit = hitTest(x, y, surface, source.blockId);
    const target = hit === "keep" ? previous?.target : hit;
    store.set({
      source,
      x,
      y,
      target,
      preview: target
        ? previewRect(target, surface, deps.root(), source.blockId)
        : undefined,
    });
  };

  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return;
    if (!dragging) {
      if (
        Math.hypot(move.clientX - startX, move.clientY - startY) <
        DRAG_THRESHOLD
      ) {
        return;
      }
      dragging = true;
      document.body.style.userSelect = "none";
    }
    move.preventDefault();
    update(move.clientX, move.clientY);
  };

  const finish = (commit: boolean) => {
    const target = store.get()?.target;
    window.removeEventListener("pointermove", onMove, true);
    window.removeEventListener("pointerup", onUp, true);
    window.removeEventListener("pointercancel", onCancel, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("blur", onCancel);
    if (handle.hasPointerCapture(pointerId)) {
      handle.releasePointerCapture(pointerId);
    }
    document.body.style.userSelect = "";
    store.set(undefined);
    if (commit && dragging && target) deps.drop(source.blockId, target);
  };

  const onUp = (up: PointerEvent) => {
    if (up.pointerId === pointerId) finish(true);
  };
  const onCancel = () => finish(false);
  const onKey = (key: KeyboardEvent) => {
    if (!dragging || key.key !== "Escape") return;
    key.preventDefault();
    key.stopPropagation();
    finish(false);
  };

  window.addEventListener("pointermove", onMove, true);
  window.addEventListener("pointerup", onUp, true);
  window.addEventListener("pointercancel", onCancel, true);
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("blur", onCancel);
};

/** `undefined` means "no valid drop here"; `"keep"` means the pointer is in a gutter, so keep the last target. */
const hitTest = (
  x: number,
  y: number,
  surface: HTMLElement,
  sourceId: string,
): DropTarget | undefined | "keep" => {
  const dock = surface.getBoundingClientRect();
  if (x < dock.left || x > dock.right || y < dock.top || y > dock.bottom) {
    return undefined;
  }

  const edges: [DockSide, number][] = [
    ["left", x - dock.left],
    ["right", dock.right - x],
    ["above", y - dock.top],
    ["below", dock.bottom - y],
  ];
  const [nearestSide, nearestDistance] = edges.reduce((a, b) =>
    b[1] < a[1] ? b : a,
  );
  if (nearestDistance < EDGE_BAND) return { kind: "edge", side: nearestSide };

  for (const element of surface.querySelectorAll<HTMLElement>(
    "[data-block-id]",
  )) {
    const rect = element.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      continue;
    }
    const blockId = element.dataset.blockId as string;
    if (blockId === sourceId) return undefined;
    const nx = (x - rect.left) / rect.width;
    const ny = (y - rect.top) / rect.height;
    if (
      nx > CENTER_START &&
      nx < CENTER_END &&
      ny > CENTER_START &&
      ny < CENTER_END
    ) {
      return { kind: "block", blockId, zone: "center" };
    }
    const zones: [DockSide, number][] = [
      ["left", nx],
      ["right", 1 - nx],
      ["above", ny],
      ["below", 1 - ny],
    ];
    const [zone] = zones.reduce((a, b) => (b[1] < a[1] ? b : a));
    return { kind: "block", blockId, zone };
  }
  return "keep";
};

const sideOf = (
  rect: ViewportRect,
  side: DockSide,
  share: number,
): ViewportRect => {
  switch (side) {
    case "left":
      return { ...rect, width: rect.width * share };
    case "right":
      return {
        ...rect,
        left: rect.left + rect.width * (1 - share),
        width: rect.width * share,
      };
    case "above":
      return { ...rect, height: rect.height * share };
    case "below":
      return {
        ...rect,
        top: rect.top + rect.height * (1 - share),
        height: rect.height * share,
      };
  }
};

const toRect = (rect: DOMRect): ViewportRect => ({
  left: rect.left,
  top: rect.top,
  width: rect.width,
  height: rect.height,
});

const previewRect = (
  target: DropTarget,
  surface: HTMLElement,
  root: LayoutNode | null,
  sourceId: string,
): ViewportRect | undefined => {
  if (target.kind === "edge") {
    const share = edgeShare(removeBlock(root, sourceId), target.side);
    return sideOf(toRect(surface.getBoundingClientRect()), target.side, share);
  }
  const element = surface.querySelector<HTMLElement>(
    `[data-block-id="${CSS.escape(target.blockId)}"]`,
  );
  if (!element) return undefined;
  const rect = toRect(element.getBoundingClientRect());
  return target.zone === "center" ? rect : sideOf(rect, target.zone, 0.5);
};

/** The live drag: a capture layer over the whole window, the drop preview and a ghost under the pointer. */
export const DockDragOverlay = ({ store }: { store: DockDragStore }) => {
  const state = useSyncExternalStore(store.subscribe, store.get);
  if (!state) return null;
  const { source, preview, target } = state;
  const Icon = source.icon;
  return createPortal(
    <div className="fixed inset-0 z-50 cursor-grabbing">
      {preview && (
        <div
          className="pointer-events-none fixed flex items-center justify-center rounded-lg border-2 border-primary bg-primary/15 transition-[left,top,width,height] duration-100 ease-out"
          style={preview}
        >
          {target?.kind === "block" && target.zone === "center" && (
            <span className="flex items-center gap-1.5 rounded-md bg-primary px-2 py-1 text-primary-foreground text-xs shadow">
              <ArrowLeftRight size={12} />
              Swap
            </span>
          )}
        </div>
      )}
      <div
        className="pointer-events-none fixed flex max-w-56 items-center gap-2 rounded-md border border-border bg-popover px-2.5 py-1.5 text-popover-foreground text-xs shadow-lg"
        style={{ left: state.x + 12, top: state.y + 12 }}
      >
        <Icon size={13} className="shrink-0 text-muted-foreground" />
        <span className="truncate">{source.title}</span>
      </div>
    </div>,
    document.body,
  );
};
