import { describe, expect, it } from "vitest";
import {
  activateTab,
  addTab,
  createTab,
  emptyLayout,
  findTab,
  isValidLayout,
  moveTab,
  placeDefaults,
  removeTab,
  setPartVisible,
  toggleMaximize,
  visibleWidgets,
} from "./layoutModel";

const ids = (
  layout: ReturnType<typeof emptyLayout>,
  part: "left" | "center" | "bottom" | "right",
) => layout.parts[part].tabs.map((t) => t.widgetId);

describe("layout model", () => {
  it("accepts its own layouts and refuses the old views-of-docks ones", () => {
    expect(isValidLayout(emptyLayout())).toBe(true);
    expect(isValidLayout({ version: 2, views: {}, activeViewId: "x" })).toBe(
      false,
    );
  });

  it("adds a tab, showing and focusing it", () => {
    const hidden = setPartVisible(emptyLayout(), "bottom", false);
    const tab = createTab("timeline");
    const layout = addTab(hidden, "bottom", tab);
    expect(layout.parts.bottom).toMatchObject({
      visible: true,
      activeTabId: tab.id,
    });
    expect(layout.focusedTabId).toBe(tab.id);
  });

  it("gives the active role to the neighbour when a tab closes", () => {
    const [a, b, c] = ["a", "b", "c"].map((w) => createTab(w));
    let layout = emptyLayout();
    for (const t of [a, b, c]) layout = addTab(layout, "center", t as never);
    layout = activateTab(layout, (b as { id: string }).id);
    layout = removeTab(layout, (b as { id: string }).id);
    expect(layout.parts.center.activeTabId).toBe((c as { id: string }).id);
    expect(layout.focusedTabId).toBe((c as { id: string }).id);
  });

  it("moves a tab to another part, or to another place in its own", () => {
    const [a, b, c] = ["a", "b", "c"].map((w) => createTab(w)) as [
      never,
      never,
      never,
    ];
    let layout = emptyLayout();
    for (const t of [a, b, c]) layout = addTab(layout, "center", t);
    layout = moveTab(layout, (a as { id: string }).id, "center", 3);
    expect(ids(layout, "center")).toEqual(["b", "c", "a"]);
    layout = moveTab(layout, (c as { id: string }).id, "right", 0);
    expect(ids(layout, "center")).toEqual(["b", "a"]);
    expect(ids(layout, "right")).toEqual(["c"]);
    expect(findTab(layout, (c as { id: string }).id)?.part).toBe("right");
  });

  it("never hides the center, and a maximized part hides the others", () => {
    let layout = setPartVisible(emptyLayout(), "center", false);
    expect(layout.parts.center.visible).toBe(true);
    layout = addTab(layout, "center", createTab("viewport"));
    layout = addTab(layout, "bottom", createTab("timeline"));
    expect(visibleWidgets(layout)).toEqual(["viewport", "timeline"]);
    expect(visibleWidgets(toggleMaximize(layout, "bottom"))).toEqual([
      "timeline",
    ]);
  });

  it("places widgets in their default part once, in order, and not again after closing", () => {
    const widgets = [
      { id: "prompts", defaultPart: "left" as const, order: 17 },
      { id: "workspace", defaultPart: "left" as const, order: 0 },
      { id: "settings" },
    ];
    let layout = placeDefaults(emptyLayout(), widgets);
    expect(ids(layout, "left")).toEqual(["workspace", "prompts"]);
    expect(ids(layout, "center")).toEqual([]);
    const prompts = layout.parts.left.tabs[1] as { id: string };
    layout = placeDefaults(removeTab(layout, prompts.id), widgets);
    expect(ids(layout, "left")).toEqual(["workspace"]);
  });

  it("leaves out widgets the settings hide", () => {
    const layout = placeDefaults(
      emptyLayout(),
      [{ id: "prompts", defaultPart: "left" }],
      new Set(["prompts"]),
    );
    expect(ids(layout, "left")).toEqual([]);
    expect(layout.placed).toEqual(["prompts"]);
  });
});
