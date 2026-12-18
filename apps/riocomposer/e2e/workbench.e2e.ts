import { RioApp } from "@riocomposer/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Part = { shown: boolean; tabs: { widgetId: string }[] };
type State = { parts: Record<string, Part> };

let app: RioApp;
beforeAll(async () => {
  app = await RioApp.launch();
});
afterAll(() => app?.close());

const widgetsIn = async (part: string) =>
  ((await app.state()) as State).parts[part]?.tabs.map((t) => t.widgetId);

describe("the workbench", () => {
  it("hides and shows the side bar with ⌘B", async () => {
    expect(((await app.state()) as State).parts.left?.shown).toBe(true);
    await app.press("Meta+B");
    await app.whenIdle();
    expect(((await app.state()) as State).parts.left?.shown).toBe(false);
    await app.press("Meta+B");
    await app.whenIdle();
    expect(((await app.state()) as State).parts.left?.shown).toBe(true);
  });

  it("moves a tab to another part when it is dragged there", async () => {
    expect(await widgetsIn("right")).toContain("rio.inspector");
    await app.drag(
      { role: "tab", name: "Inspector" },
      { role: "tab", name: "Timeline" },
    );
    await app.whenIdle();
    expect(await widgetsIn("bottom")).toContain("rio.inspector");
    expect(await widgetsIn("right")).not.toContain("rio.inspector");
  });

  it("opens Settings from the gear as a center tab", async () => {
    await app.click({ role: "button", name: "Settings" });
    await app.whenIdle();
    expect(await widgetsIn("center")).toContain("riocomposer.settings");
  });

  it("logs no errors", () => {
    const errors = app
      .takeLogs({ all: true, errorsOnly: true })
      .filter((l) => l.level === "error");
    expect(errors).toEqual([]);
  });
});
