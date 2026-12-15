import type React from "react";
import { useEffect, useRef, useState } from "react";
import { cn } from "../../styling/cn";

const TILE_MIN_WIDTH = 160;
const GAP = 8;

export type GalleryTileState = { selected: boolean };

export type GalleryProps<T> = {
  /** `undefined` while loading; render a loading state through `children`. */
  items: T[] | undefined;
  getId: (item: T) => string;
  /** Fills a square tile. */
  renderTile: (item: T, state: GalleryTileState) => React.ReactNode;
  selectedId?: string;
  onSelect: (item: T) => void;
  /** Enter or double-click. */
  onActivate?: (item: T) => void;
  /** Runs before the gallery's own key handling; call `preventDefault()` to skip it. */
  onKeyDown?: (event: React.KeyboardEvent) => void;
  className?: string;
  style?: React.CSSProperties;
  /** Shown above the grid (loading, errors, empty states). */
  children?: React.ReactNode;
};

export const Gallery = <T,>({
  items,
  getId,
  renderTile,
  selectedId,
  onSelect,
  onActivate,
  onKeyDown,
  className,
  style,
  children,
}: GalleryProps<T>) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const observer = new ResizeObserver(([entry]) => {
      const width = entry?.contentRect.width ?? 0;
      setColumns(
        Math.max(1, Math.floor((width + GAP) / (TILE_MIN_WIDTH + GAP))),
      );
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    containerRef.current
      ?.querySelector(`[data-gallery-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const list = items ?? [];

  const handleKeyDown = (event: React.KeyboardEvent) => {
    onKeyDown?.(event);
    if (event.defaultPrevented || list.length === 0) return;
    const index = list.findIndex((item) => getId(item) === selectedId);
    const select = (to: number) => {
      const target = list[Math.max(0, Math.min(list.length - 1, to))];
      if (target) onSelect(target);
    };
    const step: Record<string, number> = {
      ArrowRight: 1,
      ArrowLeft: -1,
      ArrowDown: columns,
      ArrowUp: -columns,
    };
    const delta = step[event.key];
    if (delta !== undefined) {
      event.preventDefault();
      select(index < 0 ? 0 : index + delta);
      return;
    }
    switch (event.key) {
      case "Home":
        event.preventDefault();
        select(0);
        break;
      case "End":
        event.preventDefault();
        select(list.length - 1);
        break;
      case "Enter": {
        const item = list[index];
        if (!item) break;
        event.preventDefault();
        onActivate?.(item);
        break;
      }
    }
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the gallery is keyboard-navigable
    <div
      ref={containerRef}
      data-component="Gallery"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the gallery is keyboard-navigable
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={cn("min-h-0 overflow-y-auto p-2 outline-none", className)}
      style={style}
    >
      {children}
      <div
        className="grid"
        style={{
          gap: GAP,
          gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        }}
      >
        {list.map((item) => {
          const id = getId(item);
          const selected = id === selectedId;
          return (
            <button
              key={id}
              type="button"
              tabIndex={-1}
              data-gallery-id={id}
              className={cn(
                "relative aspect-square cursor-pointer overflow-hidden rounded-md bg-muted outline-none ring-offset-2 ring-offset-background",
                selected && "ring-2 ring-ring",
              )}
              onClick={() => {
                onSelect(item);
                containerRef.current?.focus();
              }}
              onDoubleClick={() => onActivate?.(item)}
            >
              {renderTile(item, { selected })}
            </button>
          );
        })}
      </div>
    </div>
  );
};
