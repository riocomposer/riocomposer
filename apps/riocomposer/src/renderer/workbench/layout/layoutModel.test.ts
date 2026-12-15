import type { LayoutNode, SplitNode } from "@riocomposer/sdk";
import { describe, expect, it } from "vitest";
import {
  allBlocks,
  blockRects,
  createBlock,
  createViewState,
  emptyLayout,
  insertBlock,
  instantiateTemplate,
  isValidLayout,
  moveBlock,
  removeBlock,
  setSplitSizes,
  updateBlock,
} from "./layoutModel";

const sumsToOne = (node: LayoutNode) => {
  if (node.type === "split") {
    expect(node.sizes.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    node.children.forEach(sumsToOne);
  }
};

describe("layoutModel", () => {
  it("updates block state and split sizes immutably", () => {
    const root = instantiateTemplate({
      split: "row",
      children: [{ widget: "a" }, { widget: "b" }],
    }) as SplitNode;
    const a = allBlocks(root)[0];
    if (!a) throw new Error("expected a block");
    const updated = updateBlock(root, a.id, { state: { n: 1 } });
    expect(allBlocks(updated)[0]?.state).toEqual({ n: 1 });
    expect(a.state).toBeUndefined();
    const resized = setSplitSizes(root, root.id, [3, 1]) as SplitNode;
    expect(resized.sizes).toEqual([0.75, 0.25]);
  });

  it("inserts beside a block, joining a split in the same direction", () => {
    const root = instantiateTemplate({
      split: "row",
      children: [{ widget: "a" }, { widget: "b" }],
    });
    const b = allBlocks(root)[1];
    if (!b) throw new Error("expected a block");
    const next = insertBlock(root, b.id, createBlock("c"), "right");
    expect(allBlocks(next).map((x) => x.widgetId)).toEqual(["a", "b", "c"]);
    expect(next.type === "split" && next.children).toHaveLength(3);
    sumsToOne(next);

    const below = insertBlock(next, b.id, createBlock("d"), "below");
    expect(allBlocks(below).map((x) => x.widgetId)).toEqual([
      "a",
      "b",
      "d",
      "c",
    ]);
    sumsToOne(below);
    expect(insertBlock(null, undefined, createBlock("e")).type).toBe("block");
  });

  it("removes a block and collapses a split left with one child", () => {
    const root = instantiateTemplate({
      split: "row",
      children: [{ widget: "a" }, { widget: "b" }],
    });
    const a = allBlocks(root)[0];
    if (!a) throw new Error("expected a block");
    const next = removeBlock(root, a.id);
    expect(next?.type).toBe("block");
    expect(allBlocks(next).map((x) => x.widgetId)).toEqual(["b"]);
    expect(removeBlock(next, allBlocks(next)[0]?.id ?? "")).toBeNull();
  });

  it("moves blocks: swap in the centre, split beside, dock along an edge", () => {
    const root = instantiateTemplate({
      split: "row",
      children: [{ widget: "a" }, { widget: "b" }, { widget: "c" }],
    });
    const [a, , c] = allBlocks(root);
    if (!a || !c) throw new Error("expected blocks");
    const order = (node: LayoutNode | null) =>
      allBlocks(node).map((x) => x.widgetId);

    expect(
      order(
        moveBlock(root, a.id, { kind: "block", blockId: c.id, zone: "center" }),
      ),
    ).toEqual(["c", "b", "a"]);
    const beside = moveBlock(root, a.id, {
      kind: "block",
      blockId: c.id,
      zone: "below",
    });
    expect(order(beside)).toEqual(["b", "c", "a"]);
    if (beside) sumsToOne(beside);
    const docked = moveBlock(root, c.id, { kind: "edge", side: "above" });
    expect(docked?.type === "split" && docked.direction).toBe("column");
    expect(order(docked)).toEqual(["c", "a", "b"]);
    expect(
      moveBlock(root, a.id, { kind: "block", blockId: a.id, zone: "left" }),
    ).toBe(root);
  });

  it("validates layouts", () => {
    expect(isValidLayout(emptyLayout("riocomposer.agent"))).toBe(true);
    expect(
      isValidLayout({
        version: 2,
        activeViewId: "v",
        views: { v: createViewState({ widget: "chat" }) },
      }),
    ).toBe(true);
    expect(isValidLayout({ version: 1, tabs: [] })).toBe(false);
    expect(
      isValidLayout({
        version: 2,
        activeViewId: "v",
        views: {
          v: {
            root: {
              type: "split",
              id: "s",
              direction: "row",
              children: [],
              sizes: [1],
            },
          },
        },
      }),
    ).toBe(false);
  });

  describe("instantiateTemplate", () => {
    it("builds blocks and splits with fresh ids and normalized sizes", () => {
      const template = {
        split: "row" as const,
        sizes: [2, 1],
        children: [
          { widget: "chat", state: { n: 1 } },
          {
            split: "column" as const,
            children: [{ widget: "terminal" }, { widget: "files" }],
          },
        ],
      };
      const first = instantiateTemplate(template) as SplitNode;
      const second = instantiateTemplate(template) as SplitNode;
      expect(allBlocks(first).map((b) => b.widgetId)).toEqual([
        "chat",
        "terminal",
        "files",
      ]);
      expect(allBlocks(first)[0]?.state).toEqual({ n: 1 });
      expect(first.sizes[0]).toBeCloseTo(2 / 3);
      sumsToOne(first);
      expect(allBlocks(first)[0]?.id).not.toBe(allBlocks(second)[0]?.id);
    });

    it("collapses empty and single-child splits", () => {
      expect(instantiateTemplate({ split: "row", children: [] })).toBeNull();
      expect(instantiateTemplate(undefined)).toBeNull();
      const single = instantiateTemplate({
        split: "row",
        children: [{ widget: "chat" }],
      });
      expect(single?.type).toBe("block");
    });

    it("focuses the first block of a new view", () => {
      const state = createViewState({
        split: "row",
        children: [{ widget: "a" }, { widget: "b" }],
      });
      expect(state.focusedBlockId).toBe(allBlocks(state.root)[0]?.id);
    });
  });

  it("computes block rectangles from the tree, minus gutters", () => {
    const root = instantiateTemplate({
      split: "row",
      children: [
        { widget: "a" },
        { split: "column", children: [{ widget: "b" }, { widget: "c" }] },
      ],
    }) as LayoutNode;
    const [a, b, c] = allBlocks(root);
    if (!a || !b || !c) throw new Error("expected three blocks");
    const rects = blockRects(root, 6);
    expect(rects.get(a.id)).toEqual({
      left: { p: 0, px: 0 },
      top: { p: 0, px: 0 },
      width: { p: 0.5, px: -6 },
      height: { p: 1, px: 0 },
    });
    expect(rects.get(c.id)).toEqual({
      left: { p: 0.5, px: 0 },
      top: { p: 0.5, px: 0 },
      width: { p: 0.5, px: 0 },
      height: { p: 0.5, px: 0 },
    });
    expect(rects.get(b.id)?.height).toEqual({ p: 0.5, px: -6 });
  });
});
