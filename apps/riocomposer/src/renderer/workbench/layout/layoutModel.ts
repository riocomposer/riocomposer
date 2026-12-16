import type {
  BlockNode,
  Layout,
  LayoutNode,
  Placement,
  SplitNode,
  ViewLayoutTemplate,
  ViewState,
} from "@riocomposer/sdk";

let idCounter = 0;
export const newId = (prefix: string): string =>
  `${prefix}-${Date.now().toString(36)}-${(idCounter++).toString(36)}`;

export const createBlock = (
  widgetId: string,
  state?: unknown,
  title?: string,
): BlockNode => ({ type: "block", id: newId("b"), widgetId, state, title });

/** Turns a view's template into a fresh tree (new block and split ids). */
export const instantiateTemplate = (
  template: ViewLayoutTemplate | undefined,
): LayoutNode | null => {
  if (!template) return null;
  if ("widget" in template) {
    return createBlock(template.widget, template.state, template.title);
  }
  const children = (template.children ?? [])
    .map(instantiateTemplate)
    .filter((child): child is LayoutNode => child !== null);
  if (children.length === 0) return null;
  if (children.length === 1) return children[0] ?? null;
  const sizes =
    template.children.length === children.length && template.sizes
      ? template.sizes
      : children.map(() => 1);
  return {
    type: "split",
    id: newId("s"),
    direction: template.split === "column" ? "column" : "row",
    children,
    sizes: normalize(children.map((_, i) => sizes[i] ?? 1)),
  };
};

/** A view's state as first shown: its template, with the first block focused. */
export const createViewState = (
  template: ViewLayoutTemplate | undefined,
): ViewState => {
  const root = instantiateTemplate(template);
  return {
    root,
    focusedBlockId: allBlocks(root)[0]?.id,
    template: templateKey(template),
  };
};

export const templateKey = (template: ViewLayoutTemplate | undefined) =>
  JSON.stringify(template ?? null);

/** A tree's arrangement without ids or sizes: which widgets, split which way. */
const shapeOf = (node: LayoutNode | null): unknown =>
  !node
    ? null
    : node.type === "block"
      ? node.widgetId
      : { [node.direction]: node.children.map(shapeOf) };

/**
 * Whether a saved view is still exactly as its template made it, so a newer
 * template may replace it. Views saved before templates were recorded count
 * as untouched when every widget they show is in the new template.
 */
export const isUntouched = (
  view: ViewState,
  current: ViewLayoutTemplate | undefined,
): boolean => {
  if (view.template !== undefined) {
    const made = instantiateTemplate(JSON.parse(view.template));
    return JSON.stringify(shapeOf(made)) === JSON.stringify(shapeOf(view.root));
  }
  const blocks = allBlocks(view.root);
  const wanted = new Set(
    allBlocks(instantiateTemplate(current)).map((b) => b.widgetId),
  );
  return blocks.length > 0 && blocks.every((b) => wanted.has(b.widgetId));
};

export const emptyLayout = (activeViewId: string): Layout => ({
  version: 2,
  views: {},
  activeViewId,
});

export const allBlocks = (node: LayoutNode | null): BlockNode[] => {
  if (!node) return [];
  if (node.type === "block") return [node];
  return node.children.flatMap(allBlocks);
};

export const findBlock = (
  node: LayoutNode | null,
  id: string,
): BlockNode | undefined => allBlocks(node).find((block) => block.id === id);

export const findBlockInLayout = (
  layout: Layout,
  blockId: string,
): { viewId: string; view: ViewState; block: BlockNode } | undefined => {
  for (const [viewId, view] of Object.entries(layout.views)) {
    const block = findBlock(view.root, blockId);
    if (block) return { viewId, view, block };
  }
  return undefined;
};

const normalize = (sizes: number[]): number[] => {
  const total = sizes.reduce((sum, s) => sum + s, 0);
  if (total <= 0) return sizes.map(() => 1 / sizes.length);
  return sizes.map((s) => s / total);
};

const mapNode = (
  node: LayoutNode,
  fn: (node: LayoutNode) => LayoutNode | null,
): LayoutNode | null => {
  const mapped = fn(node);
  if (!mapped || mapped.type === "block") return mapped;
  const children: LayoutNode[] = [];
  const sizes: number[] = [];
  mapped.children.forEach((child, index) => {
    const next = mapNode(child, fn);
    if (next) {
      children.push(next);
      sizes.push(mapped.sizes[index] ?? 1 / mapped.children.length);
    }
  });
  if (children.length === 0) return null;
  if (children.length === 1) return children[0] ?? null;
  return { ...mapped, children, sizes: normalize(sizes) };
};

export const updateBlock = (
  root: LayoutNode | null,
  blockId: string,
  patch: Partial<Omit<BlockNode, "type" | "id">>,
): LayoutNode | null =>
  root
    ? mapNode(root, (node) =>
        node.type === "block" && node.id === blockId
          ? { ...node, ...patch }
          : node,
      )
    : null;

export const setSplitSizes = (
  root: LayoutNode | null,
  splitId: string,
  sizes: number[],
): LayoutNode | null =>
  root
    ? mapNode(root, (node) =>
        node.type === "split" && node.id === splitId
          ? { ...node, sizes: normalize(sizes) }
          : node,
      )
    : null;

/** Inserts `block` next to the block `targetId`. With no root, the block becomes the root. */
export const insertBlock = (
  root: LayoutNode | null,
  targetId: string | undefined,
  block: BlockNode,
  placement: Placement = "right",
): LayoutNode => {
  if (!root) return block;
  const target =
    targetId && findBlock(root, targetId)
      ? targetId
      : allBlocks(root).at(-1)?.id;
  if (!target) return block;
  if (placement === "replace") {
    return (
      mapNode(root, (node) => (node.id === target ? block : node)) ?? block
    );
  }

  const direction: SplitNode["direction"] =
    placement === "left" || placement === "right" ? "row" : "column";
  const after = placement === "right" || placement === "below";

  const insertInto = (node: LayoutNode): LayoutNode => {
    if (node.type === "block") {
      if (node.id !== target) return node;
      return {
        type: "split",
        id: newId("s"),
        direction,
        children: after ? [node, block] : [block, node],
        sizes: [0.5, 0.5],
      };
    }
    const index = node.children.findIndex(
      (c) => c.type === "block" && c.id === target,
    );
    if (index >= 0 && node.direction === direction) {
      const share = (node.sizes[index] ?? 0) / 2;
      const children = [...node.children];
      const sizes = [...node.sizes];
      sizes[index] = share;
      const insertAt = after ? index + 1 : index;
      children.splice(insertAt, 0, block);
      sizes.splice(insertAt, 0, share);
      return { ...node, children, sizes: normalize(sizes) };
    }
    return { ...node, children: node.children.map(insertInto) };
  };
  return insertInto(root);
};

export const removeBlock = (
  root: LayoutNode | null,
  blockId: string,
): LayoutNode | null =>
  root ? mapNode(root, (node) => (node.id === blockId ? null : node)) : null;

export type DockSide = "left" | "right" | "above" | "below";

/** Where a dragged block lands: beside or swapped with another block, or along an edge of the whole dock. */
export type DropTarget =
  | { kind: "block"; blockId: string; zone: DockSide | "center" }
  | { kind: "edge"; side: DockSide };

export const swapBlocks = (
  root: LayoutNode | null,
  firstId: string,
  secondId: string,
): LayoutNode | null => {
  const first = findBlock(root, firstId);
  const second = findBlock(root, secondId);
  if (!root || !first || !second || firstId === secondId) return root;
  return mapNode(root, (node) =>
    node.id === firstId ? second : node.id === secondId ? first : node,
  );
};

/** The share of the dock a block docked at `side` gets. */
export const edgeShare = (root: LayoutNode | null, side: DockSide): number => {
  if (!root) return 1;
  const direction = side === "left" || side === "right" ? "row" : "column";
  return root.type === "split" && root.direction === direction
    ? 1 / (root.children.length + 1)
    : 0.5;
};

/** Places `block` along one edge of the whole dock, spanning its full height or width. */
export const dockAtEdge = (
  root: LayoutNode | null,
  block: BlockNode,
  side: DockSide,
): LayoutNode => {
  if (!root) return block;
  const direction = side === "left" || side === "right" ? "row" : "column";
  const after = side === "right" || side === "below";
  const share = edgeShare(root, side);
  if (root.type === "split" && root.direction === direction) {
    const sizes = normalize(root.sizes).map((s) => s * (1 - share));
    return {
      ...root,
      children: after ? [...root.children, block] : [block, ...root.children],
      sizes: after ? [...sizes, share] : [share, ...sizes],
    };
  }
  return {
    type: "split",
    id: newId("s"),
    direction,
    children: after ? [root, block] : [block, root],
    sizes: after ? [1 - share, share] : [share, 1 - share],
  };
};

/** Moves an existing block to a drop target. Invalid targets leave the tree untouched. */
export const moveBlock = (
  root: LayoutNode | null,
  blockId: string,
  target: DropTarget,
): LayoutNode | null => {
  const block = findBlock(root, blockId);
  if (!root || !block) return root;
  if (target.kind === "edge") {
    return dockAtEdge(removeBlock(root, blockId), block, target.side);
  }
  if (target.blockId === blockId || !findBlock(root, target.blockId)) {
    return root;
  }
  if (target.zone === "center") {
    return swapBlocks(root, blockId, target.blockId);
  }
  return insertBlock(
    removeBlock(root, blockId),
    target.blockId,
    block,
    target.zone,
  );
};

export type DockLength = { p: number; px: number };
export type DockRect = {
  left: DockLength;
  top: DockLength;
  width: DockLength;
  height: DockLength;
};

/**
 * Each block's rectangle within the dock, derived from the tree alone so blocks
 * can render in one flat, stable list and never remount when the tree changes.
 * `gap` is the pixel gutter between siblings.
 */
export const blockRects = (
  root: LayoutNode | null,
  gap: number,
): Map<string, DockRect> => {
  const rects = new Map<string, DockRect>();
  const visit = (node: LayoutNode, rect: DockRect) => {
    if (node.type === "block") {
      rects.set(node.id, rect);
      return;
    }
    const isRow = node.direction === "row";
    const main = isRow ? rect.width : rect.height;
    const start = isRow ? rect.left : rect.top;
    const sizes = normalize(node.sizes);
    let offset = 0;
    node.children.forEach((child, index) => {
      const size = sizes[index] ?? 0;
      const last = index === node.children.length - 1;
      const childStart = {
        p: start.p + offset * main.p,
        px: start.px + offset * main.px,
      };
      const childSize = {
        p: size * main.p,
        px: size * main.px - (last ? 0 : gap),
      };
      offset += size;
      visit(
        child,
        isRow
          ? { ...rect, left: childStart, width: childSize }
          : { ...rect, top: childStart, height: childSize },
      );
    });
  };
  if (root) {
    const zero = { p: 0, px: 0 };
    const full = { p: 1, px: 0 };
    visit(root, { left: zero, top: zero, width: full, height: full });
  }
  return rects;
};

/** Validates a layout read from disk (possibly edited by hand or by the agent). */
export const isValidLayout = (value: unknown): value is Layout => {
  const layout = value as Layout;
  if (
    !layout ||
    layout.version !== 2 ||
    typeof layout.activeViewId !== "string" ||
    typeof layout.views !== "object" ||
    layout.views === null
  ) {
    return false;
  }
  const validNode = (node: unknown): boolean => {
    const n = node as LayoutNode;
    if (!n || typeof n.id !== "string") return false;
    if (n.type === "block") return typeof n.widgetId === "string";
    return (
      n.type === "split" &&
      (n.direction === "row" || n.direction === "column") &&
      Array.isArray(n.children) &&
      Array.isArray(n.sizes) &&
      n.children.length === n.sizes.length &&
      n.children.every(validNode)
    );
  };
  return Object.values(layout.views).every(
    (view) =>
      typeof view === "object" &&
      view !== null &&
      (view.root === null || validNode(view.root)),
  );
};
