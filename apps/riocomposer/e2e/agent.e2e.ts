import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyWorkspace, examplesDir, RioApp } from "@riocomposer/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let app: RioApp;
let file: string;
beforeAll(async () => {
  const workspace = copyWorkspace(examplesDir(), { projects: ["html-clips"] });
  file = join(workspace, "projects/html-clips/timelines/main.rio.json");
  app = await RioApp.launch({ workspace, fakeModel: true });
  await app.run("rio.selectProject", { name: "html-clips" });
  await app.whenIdle();
});
afterAll(() => app?.close());

const markers = () =>
  (JSON.parse(readFileSync(file, "utf8")) as { markers?: { id: string }[] })
    .markers ?? [];

const ask = async (message: string) => {
  await app.click({ role: "textbox", in: { part: "right" } });
  await app.type(message);
  await app.press("Enter");
};

/** Waits for the approval card, which keeps the agent busy until someone answers. */
const card = async () => {
  for (let i = 0; i < 40; i++) {
    const found = await app.inspect({
      role: "button",
      name: "OK",
      in: { part: "right" },
    });
    if (found.found) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error("No approval card.");
};

const addMarker = (at: number) => ({
  text: `Adding a marker at ${at}s.`,
  tools: [
    {
      name: "riocomposer_run_command",
      input: { id: "timeline.addMarker", args: { at } },
    },
  ],
});

describe("the agent", () => {
  it("asks before it changes the timeline, and does it on OK", async () => {
    app.fakeModel?.script([addMarker(2), { text: "Marker m1 is at 2s." }]);
    await ask("Add a marker at 2s");
    await card();
    expect(markers()).toEqual([]);
    await app.click({ role: "button", name: "OK", in: { part: "right" } });
    expect((await app.whenIdle({ timeoutMs: 15_000 })).idle).toBe(true);
    expect(markers()).toMatchObject([{ id: "m1", at: 2 }]);
    expect(app.fakeModel?.requests.at(-1)?.last).toContain("markerId");
    expect(
      (
        await app.inspect({
          text: "Marker m1 is at 2s.",
          in: { part: "right" },
        })
      ).found,
    ).toBe(1);
  });

  it("changes nothing on Cancel, and tells the model so", async () => {
    app.fakeModel?.script([addMarker(4), { text: "Left it alone." }]);
    await ask("Add a marker at 4s");
    await card();
    await app.click({ role: "button", name: "Cancel", in: { part: "right" } });
    expect((await app.whenIdle({ timeoutMs: 15_000 })).idle).toBe(true);
    expect(markers()).toHaveLength(1);
    expect(app.fakeModel?.requests.at(-1)?.last).toContain("declined");
  });
});
