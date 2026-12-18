import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CommandRouter } from "@riocomposer/core";
import { createProject, createWorkspace } from "@riocomposer/engine";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { RioHost } from "../../../builtin-extensions/rio/host";
import { rioHostCommands } from "../../../builtin-extensions/rio/hostCommands";
import { testContext } from "../../../builtin-extensions/rio/testContext";
import { createGateway } from "../commands/gateway";
import { jsonSchemaToShape, runAgentTool } from "./harness/agentTools";
import { createRiocomposerTools } from "./riocomposerTools";

let root: string;
let host: RioHost;

const timelinePath = () => join(root, "projects/demo/timelines/main.rio.json");
const onDisk = async () => JSON.parse(await readFile(timelinePath(), "utf8"));

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rio-host-"));
  await createWorkspace(root, "Test");
  await createProject(root, "demo");

  host = new RioHost(testContext([`--workspace=${root}`]));
  await host.start();
});
afterEach(async () => {
  host.dispose();
  await rm(root, { recursive: true, force: true });
});

describe("agent file tools", () => {
  it("reviews a batch, reloads the timeline and undoes both files through the shared tools", async () => {
    const router = new CommandRouter();
    for (const spec of rioHostCommands(testContext([]), host))
      router.register(spec, "rio");
    const reviews: string[] = [];
    let accept = false;
    router.setUi({
      list: async () => [],
      run: async () => {},
      describe: async () => "",
      approve: async (request) => {
        reviews.push(request.items[0]?.detail ?? "");
        return accept ? [0] : [];
      },
    });
    const tools = createRiocomposerTools(
      createGateway(router, { kind: "agent", agent: "test" }),
    );
    const run = async (name: string, args: unknown) => {
      const tool = tools.find((t) => t.name === name);
      if (!tool) throw Error(name);
      const result = await runAgentTool(
        tool,
        z.object(jsonSchemaToShape(tool.parameters)).parse(args),
      );
      if (result.isError) throw Error(JSON.stringify(result));
      return result.content[0];
    };
    const path = "projects/demo/timelines/main.rio.json";
    const read = await run("read_file", { path });
    if (read?.type !== "text") throw Error("Missing file");
    const version = read.text.split(" ")[1];
    const original = await onDisk();
    const next = structuredClone(original);
    next.tracks[1].clips[0].start = 2;
    const added = "projects/demo/notes.md";
    const args = {
      changes: [
        { path, version, content: JSON.stringify(next) },
        { path: added, version: "new", content: "Test notes" },
      ],
    };
    await run("apply_file_changes", args);
    expect(reviews[0]).toContain("+Test notes");
    expect(await onDisk()).toEqual(original);
    accept = true;
    await run("apply_file_changes", args);
    expect(await onDisk()).toEqual(next);
    expect((await host.methods.project()).clips.title?.start).toBe(2);
    expect(await run("search_files", { query: "Test notes" })).toMatchObject({
      text: expect.stringContaining(added),
    });
    await run("undo_file_changes", {});
    expect(await onDisk()).toEqual(original);
    await expect(readFile(join(root, added))).rejects.toMatchObject({
      code: "ENOENT",
    });
  });
});
