import type { Layout, ViewLayoutTemplate, ViewState } from "@riocomposer/sdk";
import { describe, expect, it } from "vitest";
import { LayoutService } from "./LayoutService";
import { allBlocks, emptyLayout } from "./layoutModel";

const TEMPLATES: Record<string, ViewLayoutTemplate> = {
  one: { widget: "w.one" },
  two: {
    split: "row",
    children: [{ widget: "w.left" }, { widget: "w.right" }],
  },
};

const make = (layout: Layout = emptyLayout("one")) => {
  const saved: Layout[] = [];
  const service = new LayoutService(layout, {
    save: (value) => saved.push(value),
    templateOf: (id) => TEMPLATES[id],
  });
  return { service, saved };
};

const widgets = (service: LayoutService, viewId: string) =>
  allBlocks(service.get().views[viewId]?.root ?? null).map((b) => b.widgetId);

describe("LayoutService", () => {
  it("instantiates a view from its template the first time it is shown", () => {
    const { service } = make();
    service.showView("two");
    expect(service.activeViewId).toBe("two");
    expect(widgets(service, "two")).toEqual(["w.left", "w.right"]);
    expect(service.focusedBlockId).toBeDefined();
  });

  it("keeps the user's arrangement across reloads, even when it differs from the template", () => {
    const { service } = make();
    service.showView("two");
    const [left] = allBlocks(service.activeView?.root ?? null);
    if (!left) throw new Error("expected a block");
    service.setBlockState(left.id, { picked: 1 });
    service.openWidget("w.extra");

    const reloaded = make(service.get()).service;
    reloaded.ensureView("two");
    expect(widgets(reloaded, "two")).toEqual(["w.left", "w.extra", "w.right"]);
    expect(allBlocks(reloaded.get().views.two?.root ?? null)[0]?.state).toEqual(
      { picked: 1 },
    );
  });

  it("gives an untouched view a changed template, and keeps a rearranged one", () => {
    const { service } = make();
    service.showView("two");
    const saved = service.get();
    const grown = {
      ...TEMPLATES,
      two: {
        split: "row" as const,
        children: [
          { widget: "w.left" },
          { widget: "w.new" },
          { widget: "w.right" },
        ],
      },
    };
    const fresh = new LayoutService(saved, {
      save: () => undefined,
      templateOf: (id) => grown[id as keyof typeof grown],
    });
    fresh.ensureView("two");
    expect(widgets(fresh, "two")).toEqual(["w.left", "w.new", "w.right"]);

    service.openWidget("w.extra");
    const mine = new LayoutService(service.get(), {
      save: () => undefined,
      templateOf: (id) => grown[id as keyof typeof grown],
    });
    mine.ensureView("two");
    expect(widgets(mine, "two")).toEqual(["w.left", "w.extra", "w.right"]);
  });

  it("upgrades a view saved before templates were recorded only if it shows nothing the user added", () => {
    const { service } = make();
    service.showView("two");
    const legacy = service.get();
    const { template: _, ...old } = legacy.views.two as ViewState;
    const plain = {
      ...legacy,
      views: {
        ...legacy.views,
        two: { ...old, root: allBlocks(old.root)[0] ?? null },
      },
    };
    const upgraded = make(plain).service;
    upgraded.ensureView("two");
    expect(widgets(upgraded, "two")).toEqual(["w.left", "w.right"]);
  });

  it("adds widgets beside the focused block, focusing the new one", () => {
    const { service } = make();
    service.showView("two");
    const [left] = allBlocks(service.activeView?.root ?? null);
    if (!left) throw new Error("expected a block");
    service.focusBlock(left.id);
    const id = service.openWidget("w.new", { placement: "below" });
    expect(widgets(service, "two")).toEqual(["w.left", "w.new", "w.right"]);
    expect(service.focusedBlockId).toBe(id);

    service.openWidget("w.other", { viewId: "one", focus: false });
    expect(widgets(service, "one")).toEqual(["w.one", "w.other"]);
    expect(service.activeViewId).toBe("two");
  });

  it("closes blocks, moving focus to a neighbour, down to an empty view", () => {
    const { service } = make();
    service.showView("two");
    const [left, right] = allBlocks(service.activeView?.root ?? null);
    if (!left || !right) throw new Error("expected two blocks");
    service.focusBlock(left.id);
    service.closeBlock();
    expect(widgets(service, "two")).toEqual(["w.right"]);
    expect(service.focusedBlockId).toBe(right.id);
    service.closeBlock(right.id);
    expect(service.activeView?.root).toBeNull();
    expect(service.focusedBlockId).toBeUndefined();
  });

  it("moves blocks by drop target and resets a view to its template", () => {
    const { service } = make();
    service.showView("two");
    const [left, right] = allBlocks(service.activeView?.root ?? null);
    if (!left || !right) throw new Error("expected two blocks");
    service.moveBlock(left.id, {
      kind: "block",
      blockId: right.id,
      zone: "center",
    });
    expect(widgets(service, "two")).toEqual(["w.right", "w.left"]);
    service.openWidget("w.extra");
    service.resetView();
    expect(widgets(service, "two")).toEqual(["w.left", "w.right"]);
  });

  it("maximizes and focuses blocks without changing the structure", () => {
    const { service } = make();
    service.showView("two");
    const [first, second] = allBlocks(service.activeView?.root ?? null);
    if (!first || !second) throw new Error("expected two blocks");
    service.toggleMaximize(second.id);
    expect(service.activeView?.maximizedBlockId).toBe(second.id);
    service.focusRelative(1);
    expect(service.focusedBlockId).toBe(second.id);
    service.toggleMaximize(second.id);
    expect(service.activeView?.maximizedBlockId).toBeUndefined();
    expect(widgets(service, "two")).toEqual(["w.left", "w.right"]);
  });
});
