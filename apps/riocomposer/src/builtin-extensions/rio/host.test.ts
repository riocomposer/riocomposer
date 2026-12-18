import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProject, createWorkspace } from "@riocomposer/engine";
import type { HostContext } from "@riocomposer/sdk/host";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalFileSystem } from "../../main/services/fs/LocalFileSystem";
import { RioHost } from "./host";

let root: string;
let host: RioHost;
let changes: number;

const context = (args: string[]): HostContext => {
  const storage = new Map<string, unknown>();
  return {
    extension: { id: "rio", displayName: "Rio", path: "" },
    paths: {} as HostContext["paths"],
    notify() {},
    commands: {
      register: () => ({ dispose() {} }),
      execute: async () => {
        throw new Error("No commands in tests.");
      },
    },
    rpc: { handle: () => ({ dispose() {} }), emit: () => void changes++ },
    secrets: {} as HostContext["secrets"],
    storage: {
      get: async (k) => storage.get(k) as never,
      set: async (k, v) => void storage.set(k, v),
    },
    fs: new LocalFileSystem(),
    log: { info() {}, warn() {}, error() {} },
    launch: { args },
    render: async () => {
      throw new Error("No rendering in tests.");
    },
  };
};

const timelinePath = () => join(root, "projects/demo/timelines/main.rio.json");
const onDisk = async () => JSON.parse(await readFile(timelinePath(), "utf8"));
const settle = () => new Promise((resolve) => setTimeout(resolve, 450));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rio-host-"));
  await createWorkspace(root, "Test");
  await createProject(root, "demo");
  changes = 0;
  host = new RioHost(context([`--workspace=${root}`]));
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
