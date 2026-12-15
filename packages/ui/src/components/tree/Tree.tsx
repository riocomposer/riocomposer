import { ChevronRight } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef } from "react";
import { cn } from "../../styling/cn";
import { ActivityIndicator } from "../activity-indicator/ActivityIndicator";

const INDENT = 12;
const BASE_PADDING = 8;

export type TreeItemState = {
  depth: number;
  expanded: boolean;
  selected: boolean;
};

type Row<T> = {
  item: T;
  id: string;
  depth: number;
  parentId?: string;
  expandable: boolean;
  expanded: boolean;
};

type LoadingRow = { loading: true; id: string; depth: number };

type LeafGroupRow<T> = {
  leaves: T[];
  parent?: T;
  id: string;
  depth: number;
};

type AnyRow<T> = Row<T> | LoadingRow | LeafGroupRow<T>;

export type TreeProps<T> = {
  /** Top-level items; `undefined` while they load. */
  items: T[] | undefined;
  getId: (item: T) => string;
  isExpandable: (item: T) => boolean;
  /** Children of an expanded item; `undefined` while they load. */
  getChildren: (item: T) => T[] | undefined;
  expanded: readonly string[];
  onExpandedChange: (item: T, expanded: boolean) => void;
  selectedId?: string;
  onSelect: (item: T) => void;
  /** Enter or double-click on an item that can't expand. */
  onActivate?: (item: T) => void;
  renderItem: (item: T, state: TreeItemState) => React.ReactNode;
  /**
   * Renders each level's non-expandable items as one block (e.g. a grid of
   * thumbnails) directly under its parent row, above the expandable rows, so
   * a block never reads as belonging to the folder before it. Arrow keys
   * inside the block are the block's own.
   */
  renderLeafGroup?: (leaves: T[], parent: T | undefined) => React.ReactNode;
  /** Runs before the tree's own key handling; call `preventDefault()` to skip it. */
  onKeyDown?: (event: React.KeyboardEvent) => void;
  className?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
};

export const Tree = <T,>({
  items,
  getId,
  isExpandable,
  getChildren,
  expanded,
  onExpandedChange,
  selectedId,
  onSelect,
  onActivate,
  renderItem,
  renderLeafGroup,
  onKeyDown,
  className,
  style,
  children,
}: TreeProps<T>) => {
  const listRef = useRef<HTMLUListElement>(null);

  const rows = useMemo(() => {
    const expandedSet = new Set(expanded);
    const result: AnyRow<T>[] = [];
    const walk = (level: T[], depth: number, parentId?: string, parent?: T) => {
      const leaves = renderLeafGroup
        ? level.filter((item) => !isExpandable(item))
        : [];
      const rowItems = renderLeafGroup
        ? level.filter((item) => isExpandable(item))
        : level;
      if (leaves.length > 0) {
        result.push({
          leaves,
          parent,
          id: `${parentId ?? ""}\0leaves`,
          depth,
        });
      }
      for (const item of rowItems) {
        const id = getId(item);
        const expandable = isExpandable(item);
        const isExpanded = expandable && expandedSet.has(id);
        result.push({
          item,
          id,
          depth,
          parentId,
          expandable,
          expanded: isExpanded,
        });
        if (!isExpanded) continue;
        const kids = getChildren(item);
        if (kids) walk(kids, depth + 1, id, item);
        else
          result.push({
            loading: true,
            id: `${id}\0loading`,
            depth: depth + 1,
          });
      }
    };
    walk(items ?? [], 0);
    return result;
  }, [items, expanded, getId, isExpandable, getChildren, renderLeafGroup]);

  const itemRows = rows.filter(
    (row): row is Row<T> => !("loading" in row) && !("leaves" in row),
  );

  useEffect(() => {
    if (!selectedId) return;
    listRef.current
      ?.querySelector(`[data-tree-id="${CSS.escape(selectedId)}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);

  const handleKeyDown = (event: React.KeyboardEvent) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    const index = itemRows.findIndex((row) => row.id === selectedId);
    const row = itemRows[index];
    const select = (to: number) => {
      const target = itemRows[Math.max(0, Math.min(itemRows.length - 1, to))];
      if (target) onSelect(target.item);
    };
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        select(index + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        select(index < 0 ? itemRows.length - 1 : index - 1);
        break;
      case "Home":
        event.preventDefault();
        select(0);
        break;
      case "End":
        event.preventDefault();
        select(itemRows.length - 1);
        break;
      case "ArrowRight":
        if (!row?.expandable) break;
        event.preventDefault();
        if (!row.expanded) onExpandedChange(row.item, true);
        else if (itemRows[index + 1]?.parentId === row.id) select(index + 1);
        break;
      case "ArrowLeft": {
        if (!row) break;
        event.preventDefault();
        if (row.expanded) onExpandedChange(row.item, false);
        else {
          const parent = itemRows.find((r) => r.id === row.parentId);
          if (parent) onSelect(parent.item);
        }
        break;
      }
      case "Enter":
        if (!row) break;
        event.preventDefault();
        if (row.expandable) onExpandedChange(row.item, !row.expanded);
        else onActivate?.(row.item);
        break;
    }
  };

  return (
    <ul
      ref={listRef}
      data-component="Tree"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the tree is keyboard-navigable
      tabIndex={0}
      onKeyDown={handleKeyDown}
      className={cn(
        "min-h-0 overflow-y-auto py-1 text-sm outline-none",
        className,
      )}
      style={style}
    >
      {children}
      {rows.map((row) => {
        const guides = Array.from({ length: row.depth }, (_, level) => (
          <span
            // biome-ignore lint/suspicious/noArrayIndexKey: guides are positional
            key={level}
            aria-hidden
            className="absolute inset-y-0 w-px bg-border"
            style={{ left: BASE_PADDING + level * INDENT + 7 }}
          />
        ));
        const paddingLeft = BASE_PADDING + row.depth * INDENT;
        if ("loading" in row) {
          return (
            <li key={row.id} className="relative flex h-6 items-center">
              {guides}
              <span style={{ paddingLeft: paddingLeft + 18 }}>
                <ActivityIndicator size="xs" />
              </span>
            </li>
          );
        }
        if ("leaves" in row) {
          return (
            <li key={row.id} className="relative">
              {guides}
              <div style={{ paddingLeft: paddingLeft + 18 }}>
                {renderLeafGroup?.(row.leaves, row.parent)}
              </div>
            </li>
          );
        }
        const selected = row.id === selectedId;
        return (
          <li key={row.id} data-tree-id={row.id} className="relative">
            {guides}
            <button
              type="button"
              tabIndex={-1}
              className={cn(
                "flex h-6 w-full cursor-pointer items-center gap-1 pr-3 text-left hover:bg-muted",
                selected && "bg-muted",
              )}
              style={{ paddingLeft }}
              onClick={() => {
                onSelect(row.item);
                if (row.expandable) onExpandedChange(row.item, !row.expanded);
                listRef.current?.focus();
              }}
              onDoubleClick={() => {
                if (!row.expandable) onActivate?.(row.item);
              }}
            >
              <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
                {row.expandable && (
                  <ChevronRight
                    size={14}
                    className={cn(
                      "transition-transform",
                      row.expanded && "rotate-90",
                    )}
                  />
                )}
              </span>
              {renderItem(row.item, {
                depth: row.depth,
                expanded: row.expanded,
                selected,
              })}
            </button>
          </li>
        );
      })}
    </ul>
  );
};
