/**
 * The dock layout, persisted as plain JSON. Each view holds a tree of splits
 * whose leaves are blocks; every block shows one widget instance.
 */
export type LayoutNode = SplitNode | BlockNode;

export type SplitNode = {
  type: "split";
  id: string;
  direction: "row" | "column";
  children: LayoutNode[];
  /** Relative sizes of the children, summing to 1. */
  sizes: number[];
};

export type BlockNode = {
  type: "block";
  id: string;
  widgetId: string;
  /** Widget-owned state; survives reloads because it lives here, not in React. */
  state?: unknown;
  title?: string;
};

/** The user's arrangement of one view. Absent until the view is first shown (it starts from the view's template, then belongs to the user). */
export type ViewState = {
  root: LayoutNode | null;
  focusedBlockId?: string;
  maximizedBlockId?: string;
  /** The template this arrangement started from (as JSON), so a changed template can replace an arrangement the user never touched. */
  template?: string;
};

export type Layout = {
  version: 2;
  /** The runtime state of each view that has been shown, by view id. */
  views: Record<string, ViewState>;
  activeViewId: string;
};

/** Where a new block goes relative to an existing one. */
export type Placement = "right" | "below" | "left" | "above" | "replace";

export type OpenWidgetOptions = {
  /** The view to add it to. Default: the active view. */
  viewId?: string;
  /** Where to put the new block relative to `relativeTo`. Default: "right". */
  placement?: Placement;
  /** Block to place relative to; defaults to the view's focused block. */
  relativeTo?: string;
  state?: unknown;
  title?: string;
  /** Focus the new block. Default: true. */
  focus?: boolean;
};
