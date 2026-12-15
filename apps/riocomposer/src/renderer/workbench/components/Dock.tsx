import type { LayoutNode, SplitNode, ViewState } from "@riocomposer/sdk";
import {
  cn,
  HorizontalResizeHandle,
  VerticalResizeHandle,
} from "@riocomposer/ui";
import {
  type CSSProperties,
  type MouseEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  allBlocks,
  blockRects,
  type DockLength,
  type DockRect,
} from "../layout/layoutModel";
import { useWorkbench } from "../WorkbenchContext";
import { Block } from "./Block";
import {
  beginBlockDrag,
  DockDragContext,
  type DockDragContextValue,
  DockDragOverlay,
  DockDragStore,
} from "./dockDrag";
import { EmptyDock } from "./EmptyDock";

const MIN_SIZE = 0.08;
/** Gutter between blocks; matches the `pr-1.5`/`pb-1.5` of the split tree. */
const GAP = 6;
const MOVE_ANIMATION_MS = 200;

export const Dock = ({ view }: { view: ViewState }) =>
  view.root ? <DockSurface view={view} root={view.root} /> : <EmptyDock />;

const length = ({ p, px }: DockLength) => `calc(${p * 100}% + ${px}px)`;
const rectStyle = (rect: DockRect): CSSProperties => ({
  left: length(rect.left),
  top: length(rect.top),
  width: length(rect.width),
  height: length(rect.height),
});
const FULL: CSSProperties = { left: 0, top: 0, width: "100%", height: "100%" };

/**
 * Two layers: the split tree (only gutters and resize handles) and, above it,
 * every block in one flat list positioned from the tree. Moving, maximizing
 * or resizing a block changes only its position, never its place in the
 * React tree, so widgets keep their state (an editor keeps its undo stack).
 */
const DockSurface = ({ view, root }: { view: ViewState; root: LayoutNode }) => {
  const { workbench } = useWorkbench();
  const surfaceRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef(root);
  rootRef.current = root;
  const [store] = useState(() => new DockDragStore());
  const [animating, setAnimating] = useState(false);
  const rects = useMemo(() => blockRects(root, GAP), [root]);
  const blocks = useMemo(
    () =>
      allBlocks(root).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
    [root],
  );
  const maximizedId = blocks.some((b) => b.id === view.maximizedBlockId)
    ? view.maximizedBlockId
    : undefined;

  useEffect(() => {
    if (!animating) return;
    const timer = setTimeout(() => setAnimating(false), MOVE_ANIMATION_MS);
    return () => clearTimeout(timer);
  }, [animating]);

  const drag = useMemo<DockDragContextValue>(
    () => ({
      store,
      startDrag: maximizedId
        ? undefined
        : (event, source) => {
            const surface = surfaceRef.current;
            if (!surface) return;
            beginBlockDrag(event, source, {
              store,
              surface,
              root: () => rootRef.current,
              drop: (blockId, target) => {
                setAnimating(true);
                workbench.layout.moveBlock(blockId, target);
              },
            });
          },
    }),
    [store, maximizedId, workbench],
  );

  return (
    <DockDragContext.Provider value={drag}>
      <div className="flex h-full min-h-0 pr-1.5 pb-1.5">
        <div ref={surfaceRef} className="relative min-h-0 min-w-0 flex-1">
          {!maximizedId && (
            <div className="pointer-events-none absolute inset-0 flex">
              <DockNode node={root} />
            </div>
          )}
          {blocks.map((block) => {
            const isMaximized = block.id === maximizedId;
            const hidden = maximizedId !== undefined && !isMaximized;
            const rect = rects.get(block.id);
            return (
              <div
                key={block.id}
                className={cn(
                  "absolute flex",
                  animating &&
                    "transition-[left,top,width,height] duration-200 ease-out",
                  hidden && "invisible",
                  isMaximized && "z-10",
                )}
                style={isMaximized || !rect ? FULL : rectStyle(rect)}
              >
                <Block
                  block={block}
                  focused={block.id === view.focusedBlockId}
                  maximized={isMaximized}
                />
              </div>
            );
          })}
        </div>
      </div>
      <DockDragOverlay store={store} />
    </DockDragContext.Provider>
  );
};

const DockNode = ({ node }: { node: LayoutNode }) =>
  node.type === "block" ? <div className="flex-1" /> : <Split split={node} />;

const Split = ({ split }: { split: SplitNode }) => {
  const { workbench } = useWorkbench();
  const containerRef = useRef<HTMLDivElement>(null);
  const isRow = split.direction === "row";

  const startResize = (index: number, event: MouseEvent) => {
    event.preventDefault();
    const container = containerRef.current;
    if (!container) return;
    const rect = container.getBoundingClientRect();
    const total = isRow ? rect.width : rect.height;
    const start = isRow ? event.clientX : event.clientY;
    const initial = [...split.sizes];
    const pair = (initial[index] ?? 0) + (initial[index + 1] ?? 0);

    const onMove = (move: globalThis.MouseEvent) => {
      const delta = ((isRow ? move.clientX : move.clientY) - start) / total;
      const first = Math.min(
        pair - MIN_SIZE,
        Math.max(MIN_SIZE, (initial[index] ?? 0) + delta),
      );
      const sizes = [...initial];
      sizes[index] = first;
      sizes[index + 1] = pair - first;
      workbench.layout.setSizes(split.id, sizes);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
    };
    document.body.style.cursor = isRow ? "col-resize" : "row-resize";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      ref={containerRef}
      className={
        isRow
          ? "flex min-h-0 min-w-0 flex-1 flex-row"
          : "flex min-h-0 min-w-0 flex-1 flex-col"
      }
    >
      {split.children.map((child, index) => {
        const last = index === split.children.length - 1;
        return (
          <div
            key={child.id}
            className="relative flex min-h-0 min-w-0"
            style={{ flex: `${split.sizes[index] ?? 1} 1 0` }}
          >
            <div
              className={cn(
                "flex min-h-0 min-w-0 flex-1",
                !last && (isRow ? "pr-1.5" : "pb-1.5"),
              )}
            >
              <DockNode node={child} />
            </div>
            {!last && (
              <div className="pointer-events-auto contents">
                {isRow ? (
                  <HorizontalResizeHandle
                    align="right"
                    onMouseDown={(e) => startResize(index, e)}
                  />
                ) : (
                  <VerticalResizeHandle
                    align="bottom"
                    onMouseDown={(e) => startResize(index, e)}
                  />
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
