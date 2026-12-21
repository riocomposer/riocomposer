import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, createWorkspace } from "@riocomposer/engine";

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RioHost } from "./host";
import { testContext } from "./testContext";

let root: string;
let host: RioHost;
let changes: number;

const timelinePath = () => join(root, "projects/demo/timelines/main.rio.json");
const onDisk = async () => JSON.parse(await readFile(timelinePath(), "utf8"));
const settle = () => new Promise((resolve) => setTimeout(resolve, 450));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rio-host-"));
  await createWorkspace(root, "Test");
  await createProject(root, "demo");
  changes = 0;
  host = new RioHost(
    testContext([`--workspace=${root}`], () => void changes++),
  );
  await host.start();
});
afterEach(async () => {
  host.dispose();
  await rm(root, { recursive: true, force: true });
});

describe("RioHost", () => {
  it("opens the workspace it was launched on", async () => {
    const state = await host.methods.state();
    expect(state.name).toBe("Test");
    expect(state.selected).toBe("demo");
    expect(state.trusted).toBe(false);
  });

  it("applies an operation to the file and undoes it", async () => {
    const before = await onDisk();
    const view = await host.methods.apply(
      undefined,
      { op: "updateClip", clipId: "title", changes: { start: 1 } },
      "Move title",
    );
    expect(view.clips.title?.start).toBe(1);
    expect((await onDisk()).tracks[1].clips[0].start).toBe(1);
    await host.methods.undo();
    expect(await onDisk()).toEqual(before);
  });

  it("refuses an operation that does not fit, and changes nothing", async () => {
    const before = await readFile(timelinePath(), "utf8");
    await expect(
      host.methods.apply(undefined, { op: "removeClip", clipId: "nope" }, "x"),
    ).rejects.toThrow('no clip "nope"');
    expect(await readFile(timelinePath(), "utf8")).toBe(before);
    expect((await host.methods.project()).canUndo).toBe(false);
  });

  it("makes an edit made outside Rio undoable", async () => {
    await host.methods.project();
    const doc = await onDisk();
    doc.tracks[0].clips[0].duration = 9;
    await writeFile(timelinePath(), JSON.stringify(doc));
    await settle();
    const view = await host.methods.project();
    expect(view.clips.bg?.end).toBe(9);
    expect(view.canUndo).toBe(true);
    await host.methods.undo();
    expect((await onDisk()).tracks[0].clips[0].duration).toBe(5);
  });

  it("keeps the last good timeline while the file is broken, and will not overwrite it", async () => {
    await host.methods.project();
    await writeFile(timelinePath(), "{ broken");
    await settle();
    const view = await host.methods.project();
    expect(view.broken).toBe(true);
    expect(view.timeline?.tracks).toHaveLength(2);
    expect(
      view.diagnostics.some((d) => d.message.startsWith("Not valid JSON")),
    ).toBe(true);
    await expect(
      host.methods.apply(undefined, { op: "removeClip", clipId: "bg" }, "x"),
    ).rejects.toThrow("Fix the file first");
    expect(await readFile(timelinePath(), "utf8")).toBe("{ broken");
    expect(changes).toBeGreaterThan(0);
  });
});

describe("agent file tools", () => {
  it("rolls back earlier writes on conflict and rejects stale or ambiguous edits", async () => {
    const path = "notes.md";
    await writeFile(join(root, path), "abc abc");
    const version = (await host.files.read(path)).split(" ")[1] ?? "";
    await expect(
      host.files.prepare({
        changes: [{ path, version, oldText: "abc", newText: "x" }],
      }),
    ).rejects.toThrow("exactly once");
    const id = await host.files.prepare({
      changes: [
        { path: "new.md", version: "new", content: "new" },
        { path, version, oldText: "abc abc", newText: "x" },
      ],
    });
    await writeFile(join(root, path), "manual change");
    await expect(host.applyFiles(id)).rejects.toThrow("Conflict");
    await expect(readFile(join(root, "new.md"))).rejects.toMatchObject({
      code: "ENOENT",
    });
    expect(await readFile(join(root, path), "utf8")).toBe("manual change");
    await expect(
      host.files.prepare({ changes: [{ path, version, content: "x" }] }),
    ).rejects.toThrow("Conflict");
  });
  it("rejects traversal, links, private paths, invalid JSON and schema writes", async () => {
    await symlink(tmpdir(), join(root, "link"));
    for (const path of [
      "../outside.md",
      "/outside.md",
      "link/outside.md",
      ".git/test.md",
      ".rio/schemas/test.json",
      "invalid.json",
    ]) {
      await expect(
        host.files.prepare({
          changes: [{ path, version: "new", content: "bad" }],
        }),
      ).rejects.toThrow();
    }
  });
});

it("pages long files, edits exact text and protects newer changes from undo", async () => {
  const path = "large.md";
  const original = `${"x".repeat(18000)}finish`;
  await writeFile(join(root, path), original);
  const first = await host.files.read(path);
  expect(first).toContain("next offset 16000");
  expect(await host.files.read(path, 16000)).toContain("finish");
  const id = await host.files.prepare({
    changes: [
      {
        path,
        version: first.split(" ")[1] ?? "",
        oldText: "finish",
        newText: "$&",
      },
    ],
  });
  await host.applyFiles(id);
  expect(await readFile(join(root, path), "utf8")).toBe(
    `${"x".repeat(18000)}$&`,
  );
  const undo = await host.files.prepare();
  await writeFile(join(root, path), "newer");
  await expect(host.applyFiles(undo)).rejects.toThrow("Conflict");
  expect(await readFile(join(root, path), "utf8")).toBe("newer");
});

describe("compositions", () => {
  const chartPath = () => join(root, "projects/demo/timelines/chart.rio.json");

  it("are created, opened, edited and undone apart from the main timeline", async () => {
    let view = await host.methods.newComposition(undefined, "chart");
    expect(view.composition).toBe("chart");
    expect(view.compositions.map((c) => c.id)).toEqual(["main", "chart"]);
    view = await host.methods.apply(
      undefined,
      {
        op: "insertClip",
        trackId: "track-1",
        clip: { id: "bar", module: "rect", start: 0, duration: 3 },
      },
      "Add bar",
    );
    expect(view.clips.bar?.end).toBe(3);
    expect(view.compositions.find((c) => c.id === "chart")?.duration).toBe(3);
    view = await host.methods.apply(
      undefined,
      { op: "setMarker", marker: { id: "go", at: 1, beat: true } },
      "Add beat",
    );
    expect(view.compositions.find((c) => c.id === "chart")?.beats).toEqual([
      "go",
    ]);

    view = await host.methods.apply(
      undefined,
      {
        op: "insertClip",
        trackId: "titles",
        clip: {
          id: "chart",
          module: "chart",
          start: 4,
          duration: 6,
          beats: { go: 3 },
        },
      },
      "Place chart",
      "main",
    );
    expect(view.composition).toBe("main");
    expect(view.diagnostics.filter((d) => d.severity === "error")).toEqual([]);
    expect((await onDisk()).tracks[1].clips[1].module).toBe("chart");

    await host.methods.undo(undefined, "chart");
    const chart = JSON.parse(await readFile(chartPath(), "utf8"));
    expect(chart.markers).toEqual([]);
    expect((await onDisk()).tracks[1].clips[1].module).toBe("chart");

    view = await host.methods.openComposition(undefined, "main");
    expect(view.composition).toBe("main");
    expect(view.canUndo).toBe(true);
  });

  it("draws the main timeline with its compositions when rendering", async () => {
    await host.methods.newComposition(undefined, "chart");
    const project = await (
      host as unknown as {
        renderable: (name?: string) => Promise<{ compositions: object }>;
      }
    ).renderable();
    expect(Object.keys(project.compositions)).toEqual(["chart"]);
  });
});

describe("Workspace memory", () => {
  it("restores the last project after restart and honours an explicit project path", async () => {
    const ctx = testContext([]);
    await ctx.storage.set("last", root);
    await ctx.storage.set("recent", ["old"]);
    host.dispose();
    host = new RioHost(ctx);
    await host.start();
    await host.methods.newProject("second");
    await host.methods.saveNamesWidth(root, 215);
    host.dispose();
    await ctx.storage.set("last", "old");
    host = new RioHost(ctx);
    await host.start();
    expect(await host.methods.state()).toMatchObject({
      selected: "second",
      namesWidth: 215,
      recent: [root, "old"],
    });
    await host.methods.open(join(root, "projects", "demo"));
    expect((await host.methods.open(root)).selected).toBe("demo");
    await host.methods.select("second");
    expect((await host.methods.open(root)).selected).toBe("second");
    await rm(join(root, "projects", "second"), { recursive: true });
    expect((await host.methods.open(root)).selected).toBe("demo");
  });
  it("isolates workspaces and ignores late resizing events", async () => {
    await host.methods.newProject("second");
    const other = join(root, "other");
    await createWorkspace(other, "Other");
    expect((await host.methods.open(other)).selected).toBeUndefined();
    await host.methods.saveNamesWidth(root, 245);
    expect((await host.methods.state()).namesWidth).toBeUndefined();
    expect((await host.methods.open(root)).selected).toBe("second");
  });
});
