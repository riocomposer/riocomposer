import type {
  Layout,
  OpenWidgetOptions,
  ViewLayoutTemplate,
  ViewState,
} from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";
import {
  allBlocks,
  createBlock,
  createViewState,
  type DropTarget,
  findBlockInLayout,
  insertBlock,
  isUntouched,
  moveBlock,
  removeBlock,
  setSplitSizes,
  templateKey,
  updateBlock,
} from "./layoutModel";

export type LayoutServiceDeps = {
  save: (layout: Layout) => void;
  /** The arrangement a view starts with. */
  templateOf: (viewId: string) => ViewLayoutTemplate | undefined;
};

/**
 * The live state of every view, plus which view is showing. A view starts
 * from its template the first time it is shown; after that the arrangement
 * belongs to the user, who can add, close, move, resize and maximize blocks.
 * Persisted (debounced) on every change.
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

  get activeViewId(): string {
    return this.layout.activeViewId;
  }

  /** The active view's state; undefined until the view has been instantiated. */
  get activeView(): ViewState | undefined {
    return this.layout.views[this.layout.activeViewId];
  }

  get focusedBlockId(): string | undefined {
    return this.activeView?.focusedBlockId;
  }

  /** Replaces the layout without persisting (e.g. layout.json edited on disk). */
  replace(layout: Layout): void {
    this.layout = layout;
    this.changed.fire(layout);
  }

  /**
   * Gives a view its starting state from its template the first time. Later
   * the user's arrangement is kept, unless the template has changed since and
   * the user never rearranged it: then the new template replaces it.
   */
  ensureView(viewId: string): ViewState {
    const existing = this.layout.views[viewId];
    const template = this.deps.templateOf(viewId);
    if (existing) {
      const key = templateKey(template);
      if (existing.template === key || !template) return existing;
      let next: ViewState;
      if (isUntouched(existing, template)) next = createViewState(template);
      else if (existing.template === undefined)
        next = { ...existing, template: key };
      else return existing;
      this.commit({
        ...this.layout,
        views: { ...this.layout.views, [viewId]: next },
      });
      return next;
    }
    const fresh = createViewState(template);
    this.commit({
      ...this.layout,
      views: { ...this.layout.views, [viewId]: fresh },
    });
    return fresh;
  }

  /** Puts a view back to its template, discarding the user's arrangement. */
  resetView(viewId = this.layout.activeViewId): void {
    this.commit({
      ...this.layout,
      views: {
        ...this.layout.views,
        [viewId]: createViewState(this.deps.templateOf(viewId)),
      },
    });
  }

  showView(viewId: string): void {
    this.ensureView(viewId);
    if (this.layout.activeViewId === viewId) return;
    this.commit({ ...this.layout, activeViewId: viewId });
  }

  /** Adds a block showing `widgetId` to a view and returns its id. */
  openWidget(widgetId: string, options: OpenWidgetOptions = {}): string {
    const viewId = options.viewId ?? this.layout.activeViewId;
    const view = this.ensureView(viewId);
    const block = createBlock(widgetId, options.state, options.title);
    const root = insertBlock(
      view.root,
      options.relativeTo ?? view.focusedBlockId,
      block,
      options.placement,
    );
    this.updateView(viewId, (v) => ({
      ...v,
      root,
      focusedBlockId: options.focus === false ? v.focusedBlockId : block.id,
      maximizedBlockId: undefined,
    }));
    return block.id;
  }

  closeBlock(blockId = this.activeView?.focusedBlockId): void {
    if (!blockId) return;
    const found = findBlockInLayout(this.layout, blockId);
    if (!found) return;
    this.updateView(found.viewId, (v) => {
      const blocks = allBlocks(v.root);
      const index = blocks.findIndex((b) => b.id === blockId);
      const root = removeBlock(v.root, blockId);
      const remaining = allBlocks(root);
      const focusedBlockId =
        v.focusedBlockId === blockId
          ? (remaining[Math.min(index, remaining.length - 1)]?.id ?? undefined)
          : v.focusedBlockId;
      return {
        root,
        focusedBlockId,
        maximizedBlockId:
          v.maximizedBlockId === blockId ? undefined : v.maximizedBlockId,
      };
    });
  }

  /** Moves a block within its view: beside or swapped with another block, or docked along an edge. */
  moveBlock(blockId: string, target: DropTarget): void {
    const found = findBlockInLayout(this.layout, blockId);
    if (!found) return;
    this.updateView(found.viewId, (v) => ({
      ...v,
      root: moveBlock(v.root, blockId, target),
      focusedBlockId: blockId,
      maximizedBlockId: undefined,
    }));
  }

  /** Focuses a block, switching to its view if needed. */
  focusBlock(blockId: string): void {
    const found = findBlockInLayout(this.layout, blockId);
    if (!found) return;
    if (
      found.view.focusedBlockId === blockId &&
      this.layout.activeViewId === found.viewId
    ) {
      return;
    }
    this.layout = { ...this.layout, activeViewId: found.viewId };
    this.updateView(found.viewId, (v) => ({ ...v, focusedBlockId: blockId }));
  }

  focusRelative(delta: number): void {
    const view = this.activeView;
    const blocks = allBlocks(view?.root ?? null);
    if (blocks.length === 0) return;
    const index = blocks.findIndex((b) => b.id === view?.focusedBlockId);
    const next = blocks[(index + delta + blocks.length) % blocks.length];
    if (next) this.focusBlock(next.id);
  }

  toggleMaximize(blockId = this.activeView?.focusedBlockId): void {
    if (!blockId) return;
    const found = findBlockInLayout(this.layout, blockId);
    if (!found) return;
    this.updateView(found.viewId, (v) => ({
      ...v,
      maximizedBlockId: v.maximizedBlockId === blockId ? undefined : blockId,
    }));
  }

  setBlockState(blockId: string, state: unknown): void {
    this.updateBlockInAnyView(blockId, { state });
  }

  setBlockTitle(blockId: string, title: string | undefined): void {
    const found = findBlockInLayout(this.layout, blockId);
    if (!found || found.block.title === title) return;
    this.updateBlockInAnyView(blockId, { title });
  }

  setSizes(splitId: string, sizes: number[]): void {
    this.updateView(this.layout.activeViewId, (v) => ({
      ...v,
      root: setSplitSizes(v.root, splitId, sizes),
    }));
  }

  private updateBlockInAnyView(
    blockId: string,
    patch: Parameters<typeof updateBlock>[2],
  ): void {
    const found = findBlockInLayout(this.layout, blockId);
    if (!found) return;
    this.updateView(found.viewId, (v) => ({
      ...v,
      root: updateBlock(v.root, blockId, patch),
    }));
  }

  private updateView(viewId: string, fn: (view: ViewState) => ViewState): void {
    const view = this.layout.views[viewId];
    if (!view) return;
    this.commit({
      ...this.layout,
      views: { ...this.layout.views, [viewId]: fn(view) },
    });
  }

  private commit(layout: Layout): void {
    this.layout = layout;
    this.changed.fire(layout);
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.deps.save(this.layout), 300);
  }
}
