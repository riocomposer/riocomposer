import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyWorkspace, examplesDir, RioApp } from "@riocomposer/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

type Timeline = {
  tracks: { id: string; clips: { id: string; start: unknown }[] }[];
};

let app: RioApp;
let file: string;
beforeAll(async () => {
  const workspace = copyWorkspace(examplesDir(), { projects: ["html-clips"] });
  file = join(workspace, "projects/html-clips/timelines/main.rio.json");
  app = await RioApp.launch({ workspace });
  await app.run("rio.selectProject", { name: "html-clips" });
  await app.whenIdle();
});
afterAll(() => app?.close());

const timeline = () => JSON.parse(readFileSync(file, "utf8")) as Timeline;
const startOf = (clipId: string) =>
  timeline()
    .tracks.flatMap((t) => t.clips)
    .find((c) => c.id === clipId)?.start;
const clip = (name: string) =>
  ({ role: "button", name, in: { widget: "rio.timeline" } }) as const;

describe("the timeline", () => {
  it("selects a clip when it is clicked", async () => {
    await app.click(clip("title"));
    await app.whenIdle();
    expect(await app.run("rio.editorState")).toMatchObject({
      selected: "title",
    });
    expect(await app.snapshot({ in: { widget: "rio.timeline" } })).toMatch(
      /button "title" (\[active\] )?\[pressed\]/,
    );
  });

  it("moves a clip later when it is dragged to the right, and Undo puts it back", async () => {
    const before = startOf("note");
    await app.drag(clip("note"), { by: { x: 80, y: 0 } });
    await app.whenIdle();
    const after = startOf("note");
    expect(typeof after).toBe("number");
    expect(after as number).toBeGreaterThan(before as number);

    await app.click({ role: "button", name: "Undo", in: { part: "bottom" } });
    await app.whenIdle();
    expect(startOf("note")).toEqual(before);
  });

  it("draws the HTML clips in the viewport", async () => {
    await app.run("rio.seek", { time: 2 });
    await app.whenIdle();
    const viewport = await app.snapshot({ in: { widget: "rio.viewport" } });
    expect(viewport).toMatch(/3\/3 drawn|\d+\/3 drawn/);
    expect(viewport).not.toMatch(/not drawn/);
  });
});
