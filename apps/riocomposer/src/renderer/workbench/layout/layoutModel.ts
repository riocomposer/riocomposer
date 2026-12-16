import {
  type Layout,
  PART_IDS,
  type Part,
  type PartId,
  type Tab,
} from "@riocomposer/sdk";

/** The smallest a side part may be, in pixels. */
export const MIN_PART_SIZE = 160;

const DEFAULT_SIZES: Record<PartId, number> = {
  left: 280,
  center: 0,
  bottom: 300,
  right: 420,
};

export const emptyLayout = (): Layout => ({
  version: 3,
  parts: Object.fromEntries(
    PART_IDS.map((id) => [
      id,
      { tabs: [], visible: true, size: DEFAULT_SIZES[id] },
    ]),
  ) as unknown as Record<PartId, Part>,
  placed: [],
});

const isPart = (value: unknown): value is Part => {
  const part = value as Part | null;
  return (
    typeof part === "object" &&
    part !== null &&
    Array.isArray(part.tabs) &&
    part.tabs.every(
      (t) => typeof t?.id === "string" && typeof t.widgetId === "string",
    ) &&
    typeof part.visible === "boolean" &&
    typeof part.size === "number"
  );
};

/** Whether a stored value is a layout this version understands. Older layouts (views of docks) are not: the app starts from the defaults. */
export const isValidLayout = (value: unknown): value is Layout => {
  const layout = value as Layout | null;
  return (
    typeof layout === "object" &&
    layout !== null &&
    layout.version === 3 &&
    Array.isArray(layout.placed) &&
    PART_IDS.every((id) => isPart(layout.parts?.[id]))
  );
};

let counter = 0;
export const createTab = (
  widgetId: string,
  state?: unknown,
  title?: string,
): Tab => ({
  id: `t${Date.now().toString(36)}${(counter++).toString(36)}`,
  widgetId,
  ...(state === undefined ? {} : { state }),
  ...(title === undefined ? {} : { title }),
});

export type FoundTab = { part: PartId; tab: Tab; index: number };

export const findTab = (
  layout: Layout,
  tabId: string,
): FoundTab | undefined => {
  for (const part of PART_IDS) {
    const index = layout.parts[part].tabs.findIndex((t) => t.id === tabId);
    const tab = layout.parts[part].tabs[index];
    if (tab) return { part, tab, index };
  }
  return undefined;
};

export const findWidget = (
  layout: Layout,
  widgetId: string,
): FoundTab | undefined => {
  for (const part of PART_IDS) {
    const index = layout.parts[part].tabs.findIndex(
      (t) => t.widgetId === widgetId,
    );
    const tab = layout.parts[part].tabs[index];
    if (tab) return { part, tab, index };
  }
  return undefined;
};

const withPart = (
  layout: Layout,
  id: PartId,
  fn: (part: Part) => Part,
): Layout => ({
  ...layout,
  parts: { ...layout.parts, [id]: fn(layout.parts[id]) },
});

/** Puts a tab into a part (at `index`, default the end) and, unless told not to, shows and focuses it. */
export const addTab = (
  layout: Layout,
  part: PartId,
  tab: Tab,
  options: { index?: number; activate?: boolean } = {},
): Layout => {
  const activate = options.activate ?? true;
  const next = withPart(layout, part, (p) => {
    const tabs = [...p.tabs];
    tabs.splice(
      Math.max(0, Math.min(options.index ?? tabs.length, tabs.length)),
      0,
      tab,
    );
    return {
      ...p,
      tabs,
      activeTabId: activate || !p.activeTabId ? tab.id : p.activeTabId,
      visible: activate ? true : p.visible,
    };
  });
  return activate
    ? { ...next, focusedTabId: tab.id, maximized: keepMaximized(next, part) }
    : next;
};

const keepMaximized = (layout: Layout, part: PartId) =>
  layout.maximized === part ? part : undefined;

/** Takes a tab out; its neighbour becomes the part's active tab. */
export const removeTab = (layout: Layout, tabId: string): Layout => {
  const found = findTab(layout, tabId);
  if (!found) return layout;
  const next = withPart(layout, found.part, (p) => {
    const tabs = p.tabs.filter((t) => t.id !== tabId);
    const activeTabId =
      p.activeTabId === tabId
        ? tabs[Math.min(found.index, tabs.length - 1)]?.id
        : p.activeTabId;
    return { ...p, tabs, activeTabId };
  });
  return {
    ...next,
    focusedTabId:
      layout.focusedTabId === tabId
        ? next.parts[found.part].activeTabId
        : layout.focusedTabId,
  };
};

/** Moves a tab to a part (another one, or a new place in its own), shows and focuses it. */
export const moveTab = (
  layout: Layout,
  tabId: string,
  part: PartId,
  index?: number,
): Layout => {
  const found = findTab(layout, tabId);
  if (!found) return layout;
  let at = index;
  if (at !== undefined && found.part === part && found.index < at) at--;
  return addTab(removeTab(layout, tabId), part, found.tab, { index: at });
};

/** Shows a tab: makes it its part's active tab, shows the part and focuses it. */
export const activateTab = (layout: Layout, tabId: string): Layout => {
  const found = findTab(layout, tabId);
  if (!found) return layout;
  const part = layout.parts[found.part];
  if (
    part.activeTabId === tabId &&
    part.visible &&
    layout.focusedTabId === tabId
  )
    return layout;
  return {
    ...withPart(layout, found.part, (p) => ({
      ...p,
      activeTabId: tabId,
      visible: true,
    })),
    focusedTabId: tabId,
    maximized:
      layout.maximized && layout.maximized !== found.part
        ? undefined
        : layout.maximized,
  };
};

export const updateTab = (
  layout: Layout,
  tabId: string,
  patch: Partial<Omit<Tab, "id">>,
): Layout => {
  const found = findTab(layout, tabId);
  if (!found) return layout;
  return withPart(layout, found.part, (p) => ({
    ...p,
    tabs: p.tabs.map((t) => (t.id === tabId ? { ...t, ...patch } : t)),
  }));
};

export const setPartVisible = (
  layout: Layout,
  part: PartId,
  visible: boolean,
): Layout => {
  if (part === "center" || layout.parts[part].visible === visible)
    return layout;
  return {
    ...withPart(layout, part, (p) => ({ ...p, visible })),
    maximized:
      !visible && layout.maximized === part ? undefined : layout.maximized,
  };
};

export const setPartSize = (
  layout: Layout,
  part: PartId,
  size: number,
): Layout =>
  withPart(layout, part, (p) => ({
    ...p,
    size: Math.max(MIN_PART_SIZE, Math.round(size)),
  }));

export const toggleMaximize = (layout: Layout, part: PartId): Layout =>
  layout.maximized === part
    ? { ...layout, maximized: undefined }
    : {
        ...withPart(layout, part, (p) => ({ ...p, visible: true })),
        maximized: part,
      };

/** Whether a part is on screen, counting a maximized part hiding the others. */
export const isPartShown = (layout: Layout, part: PartId): boolean =>
  layout.maximized
    ? layout.maximized === part
    : part === "center" || layout.parts[part].visible;

/** The widgets on screen: the active tab of every shown part. */
export const visibleWidgets = (layout: Layout): string[] =>
  PART_IDS.filter((part) => isPartShown(layout, part)).flatMap((part) => {
    const p = layout.parts[part];
    const tab = p.tabs.find((t) => t.id === p.activeTabId);
    return tab ? [tab.widgetId] : [];
  });

export type PlaceableWidget = {
  id: string;
  defaultPart?: PartId;
  order?: number;
};

/**
 * Puts each widget with a default part into it the first time it is seen,
 * ordered among that part's tabs. A widget placed once is never put back, so
 * one the user closed stays closed.
 */
export const placeDefaults = (
  layout: Layout,
  widgets: PlaceableWidget[],
  hidden: ReadonlySet<string> = new Set(),
): Layout => {
  const orderOf = new Map(widgets.map((w) => [w.id, w.order ?? 100]));
  let next = layout;
  for (const widget of widgets) {
    if (!widget.defaultPart || next.placed.includes(widget.id)) continue;
    next = { ...next, placed: [...next.placed, widget.id] };
    if (hidden.has(widget.id) || findWidget(next, widget.id)) continue;
    const order = orderOf.get(widget.id) ?? 100;
    const tabs = next.parts[widget.defaultPart].tabs;
    const index = tabs.findIndex(
      (t) => (orderOf.get(t.widgetId) ?? 100) > order,
    );
    next = addTab(next, widget.defaultPart, createTab(widget.id), {
      index: index === -1 ? undefined : index,
      activate: false,
    });
  }
  return next;
};
