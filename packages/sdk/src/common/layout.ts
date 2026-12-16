/**
 * The workbench layout, persisted as plain JSON in ~/.riocomposer/layout.json.
 * Like VS Code, the window has four parts: the left side bar (its tabs are the
 * icons of the left bar), the center, the bottom panel and the right side bar.
 * Each part holds tabs; every tab shows one widget.
 */
export type PartId = "left" | "center" | "bottom" | "right";

export const PART_IDS: readonly PartId[] = [
  "left",
  "center",
  "bottom",
  "right",
];

export type Tab = {
  id: string;
  widgetId: string;
  /** Widget-owned state; survives reloads because it lives here, not in React. */
  state?: unknown;
  title?: string;
};

export type Part = {
  tabs: Tab[];
  activeTabId?: string;
  /** Hidden parts keep their tabs. The center is always visible. */
  visible: boolean;
  /** Width (left, right) or height (bottom) in pixels; unused for the center. */
  size: number;
};

export type Layout = {
  version: 3;
  parts: Record<PartId, Part>;
  focusedTabId?: string;
  /** A part filling the window, the others hidden until restored. */
  maximized?: PartId;
  /** Widgets that have been placed in their default part once; a widget the user closed is not put back. */
  placed: string[];
};

export type OpenWidgetOptions = {
  /** Default: the widget's `defaultPart`, else the center. */
  part?: PartId;
  state?: unknown;
  title?: string;
  /** Focus the new tab. Default: true. */
  focus?: boolean;
  /** Open another tab even if the widget is already showing. Default: false, which reveals the existing tab. */
  newTab?: boolean;
};
