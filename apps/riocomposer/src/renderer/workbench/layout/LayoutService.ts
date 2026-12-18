import type { Layout, OpenWidgetOptions, PartId, Tab } from "@riocomposer/sdk";
import { PART_IDS } from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";
import {
  activateTab,
  addTab,
  createTab,
  emptyLayout,
  findTab,
  findWidget,
  isPartShown,
  moveTab,
  type PlaceableWidget,
  placeDefaults,
  removeTab,
  setPartSize,
  setPartVisible,
  toggleMaximize,
  updateTab,
} from "./layoutModel";

export type LayoutServiceDeps = {
  save: (layout: Layout) => void;
  /** The part a widget opens in when none is given. */
  defaultPartOf: (widgetId: string) => PartId | undefined;
  /** Always reuse this widget, even when the caller requests a new tab. */
  singleton?: (widgetId: string) => boolean;
  /** Returning false keeps the tab open. */
  beforeClose?: (tab: Tab) => boolean;
};

/**
 * The live workbench layout: four parts of tabs. The arrangement belongs to
 * the user; widgets with a default part are placed there once. Persisted
 * (debounced) on every change.
 */
export class LayoutService {
  private readonly changed = new Emitter<Layout>();
  readonly onDidChange = this.changed.event;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private layout: Layout,
    private readonly deps: LayoutServiceDeps,
  ) {}

  get(): Layout {
    return this.layout;
  }

  get focusedTabId(): string | undefined {
    return this.layout.focusedTabId;
  }

  /** Replaces the layout without persisting (e.g. layout.json edited on disk). */
  replace(layout: Layout): void {
    this.layout = layout;
    this.changed.fire(layout);
  }

  /** Places newly registered widgets in their default parts. */
  placeDefaults(
    widgets: PlaceableWidget[],
    hidden?: ReadonlySet<string>,
  ): void {
    const next = placeDefaults(this.layout, widgets, hidden);
    if (next !== this.layout) this.commit(next);
  }

  /** Shows a widget, revealing its tab if it has one (unless `newTab`); returns the tab id. */
  openWidget(widgetId: string, options: OpenWidgetOptions = {}): string {
    const existing =
      options.newTab && !this.deps.singleton?.(widgetId)
        ? undefined
        : findWidget(this.layout, widgetId);
    if (existing) {
      if (options.part && options.part !== existing.part)
        this.commit(moveTab(this.layout, existing.tab.id, options.part));
      else if (options.focus !== false) this.focusTab(existing.tab.id);
      return existing.tab.id;
    }
    const tab = createTab(widgetId, options.state, options.title);
    const part = options.part ?? this.deps.defaultPartOf(widgetId) ?? "center";
    this.commit(
      addTab(this.layout, part, tab, { activate: options.focus !== false }),
    );
    return tab.id;
  }

  closeTab(tabId = this.layout.focusedTabId): void {
    const found = tabId ? findTab(this.layout, tabId) : undefined;
    if (!found || this.deps.beforeClose?.(found.tab) === false) return;
    this.commit(removeTab(this.layout, found.tab.id));
  }

  /** Commits a layout computed elsewhere from the current one. */
  apply(layout: Layout): void {
    this.commit(layout);
  }

  moveTab(tabId: string, part: PartId, index?: number): void {
    this.commit(moveTab(this.layout, tabId, part, index));
  }

  focusTab(tabId: string): void {
    const next = activateTab(this.layout, tabId);
    if (next !== this.layout) this.commit(next);
  }

  /** Marks a tab focused without changing anything else (a click inside it). */
  noteFocus(tabId: string): void {
    if (this.layout.focusedTabId !== tabId)
      this.commit({ ...this.layout, focusedTabId: tabId });
  }

  /** Cycles focus through the active tabs of the parts on screen. */
  focusRelative(delta: number): void {
    const shown = PART_IDS.filter((p) => isPartShown(this.layout, p))
      .map((p) => this.layout.parts[p].activeTabId)
      .filter((id): id is string => Boolean(id));
    if (shown.length === 0) return;
    const index = shown.indexOf(this.layout.focusedTabId ?? "");
    const next = shown[(index + delta + shown.length) % shown.length];
    if (next) this.focusTab(next);
  }

  setPartVisible(part: PartId, visible: boolean): void {
    this.commit(setPartVisible(this.layout, part, visible));
  }

  togglePart(part: PartId): void {
    this.setPartVisible(part, !isPartShown(this.layout, part));
  }

  setPartSize(part: PartId, size: number): void {
    this.commit(setPartSize(this.layout, part, size));
  }

  toggleMaximize(part?: PartId): void {
    const target =
      part ??
      (this.layout.focusedTabId &&
        findTab(this.layout, this.layout.focusedTabId)?.part);
    if (target) this.commit(toggleMaximize(this.layout, target));
  }

  setTabState(tabId: string, state: unknown): void {
    this.commit(updateTab(this.layout, tabId, { state }));
  }

  setTabTitle(tabId: string, title: string | undefined): void {
    if (findTab(this.layout, tabId)?.tab.title === title) return;
    this.commit(updateTab(this.layout, tabId, { title }));
  }

  /** Back to the default arrangement: every widget goes to its default part again. */
  reset(widgets: PlaceableWidget[], hidden?: ReadonlySet<string>): void {
    this.commit(placeDefaults(emptyLayout(), widgets, hidden));
  }

  private commit(layout: Layout): void {
    if (layout === this.layout) return;
    this.layout = layout;
    this.changed.fire(layout);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.deps.save(this.layout), 300);
  }
}
