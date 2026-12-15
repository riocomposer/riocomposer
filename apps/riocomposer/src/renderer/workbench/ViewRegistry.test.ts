import type { ViewDefinition } from "@riocomposer/sdk";
import type { IconComponent } from "@riocomposer/ui";
import { describe, expect, it } from "vitest";
import {
  type RegisteredView,
  resolveViews,
  ViewRegistry,
} from "./ViewRegistry";

const Icon = (() => null) as unknown as IconComponent;
const Server = (() => null) as unknown as IconComponent;
const iconByName = (name: string) => (name === "server" ? Server : undefined);

const view = (
  id: string,
  extra: Partial<RegisteredView> = {},
): RegisteredView => ({
  id,
  title: id,
  layout: { widget: `${id}.widget` },
  extensionId: "riocomposer",
  ...extra,
});

const ids = (views: { id: string }[]) => views.map((v) => v.id);

describe("resolveViews", () => {
  it("orders by group, then order, then registration", () => {
    const resolved = resolveViews(
      [
        view("settings", { position: "bottom" }),
        view("files", { order: 20 }),
        view("agent", { order: 10 }),
        view("extra"),
      ],
      {},
      iconByName,
    );
    expect(ids(resolved)).toEqual(["agent", "files", "extra", "settings"]);
  });

  it("applies the user's order, keeping unlisted views after it", () => {
    const resolved = resolveViews(
      [
        view("a", { order: 1 }),
        view("b", { order: 2 }),
        view("c", { order: 3 }),
      ],
      { order: ["c", "a"] },
      iconByName,
    );
    expect(ids(resolved)).toEqual(["c", "a", "b"]);
  });

  it("flags hidden views and applies overrides", () => {
    const [files, agent] = resolveViews(
      [view("files", { icon: Icon }), view("agent")],
      {
        hidden: ["agent"],
        overrides: {
          files: { title: "Docs", icon: "server", position: "top" },
        },
      },
      iconByName,
    );
    expect(files).toMatchObject({ title: "Docs", icon: Server, hidden: false });
    expect(agent?.hidden).toBe(true);
  });

  it("keeps the original icon when an override names an unknown icon", () => {
    const [files] = resolveViews(
      [view("files", { icon: Icon })],
      { overrides: { files: { icon: "nope" } } },
      iconByName,
    );
    expect(files?.icon).toBe(Icon);
  });

  it("lets a later registration replace a view with the same id", () => {
    const resolved = resolveViews(
      [
        view("files"),
        view("other"),
        view("files", { title: "Mine", extensionId: "me" }),
      ],
      {},
      iconByName,
    );
    expect(ids(resolved)).toEqual(["files", "other"]);
    expect(resolved[0]).toMatchObject({ title: "Mine", extensionId: "me" });
  });
});

describe("ViewRegistry", () => {
  it("restores the shadowed view when the replacement is disposed", () => {
    const registry = new ViewRegistry(iconByName);
    const builtin: ViewDefinition = {
      id: "files",
      title: "Files",
      layout: { widget: "f" },
    };
    registry.register(builtin, "riocomposer");
    const override = registry.register({ ...builtin, title: "Mine" }, "me");
    expect(registry.get("files")?.title).toBe("Mine");
    override.dispose();
    expect(registry.get("files")?.title).toBe("Files");
  });

  it("re-resolves and notifies when settings change", () => {
    const registry = new ViewRegistry(iconByName);
    registry.register({ id: "a", title: "A", layout: { widget: "a" } }, "x");
    let changes = 0;
    registry.onDidChange(() => changes++);
    const before = registry.getAll();
    registry.setSettings({ hidden: ["a"] });
    expect(changes).toBe(1);
    expect(registry.getAll()).not.toBe(before);
    expect(registry.getVisible()).toEqual([]);
  });
});
