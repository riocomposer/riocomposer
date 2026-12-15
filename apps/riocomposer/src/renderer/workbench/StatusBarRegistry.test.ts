import type { UiContext } from "@riocomposer/sdk";
import { describe, expect, it, vi } from "vitest";
import { StatusBarRegistry } from "./StatusBarRegistry";

const ctx = {} as UiContext;
const item = (id: string, extra: object = {}) => ({
  id,
  component: () => null,
  ...extra,
});
const ids = (registry: StatusBarRegistry, side?: "left" | "right") =>
  registry.getAll(side).map((i) => i.id);

describe("StatusBarRegistry", () => {
  it("puts items on the right by default and orders each end by priority, then registration", () => {
    const registry = new StatusBarRegistry();
    registry.register(item("a"), "x", ctx);
    registry.register(item("b", { priority: -1 }), "x", ctx);
    registry.register(item("c", { alignment: "left" }), "x", ctx);
    registry.register(item("d", { alignment: "left", priority: -5 }), "x", ctx);
    registry.register(item("e"), "x", ctx);

    expect(ids(registry, "right")).toEqual(["b", "a", "e"]);
    expect(ids(registry, "left")).toEqual(["d", "c"]);
    expect(ids(registry)).toHaveLength(5);
  });

  it("lets a later registration of an id shadow the earlier one, and restores it on dispose", () => {
    const registry = new StatusBarRegistry();
    registry.register(item("a"), "builtin", ctx);
    const override = registry.register(item("a"), "user", ctx);
    expect(registry.getAll()[0]?.extensionId).toBe("user");

    override.dispose();
    expect(registry.getAll()[0]?.extensionId).toBe("builtin");
  });

  it("announces every change and bumps its version", () => {
    const registry = new StatusBarRegistry();
    const listener = vi.fn();
    registry.onDidChange(listener);
    const before = registry.getVersion();
    const handle = registry.register(item("a"), "x", ctx);
    handle.dispose();

    expect(listener).toHaveBeenCalledTimes(2);
    expect(registry.getVersion()).toBe(before + 2);
    expect(registry.getAll()).toEqual([]);
  });
});
