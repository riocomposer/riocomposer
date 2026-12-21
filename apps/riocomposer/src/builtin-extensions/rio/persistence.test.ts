import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { settingsJsonSchema } from "../../common/settings";
import { WorkspaceMemory } from "./persistence";

let root: string, home: string, dir: string, memory: WorkspaceMemory;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "workspace-test-"));
  home = join(root, "home");
  dir = join(root, ".riocomposer");
  await mkdir(home);
});
afterEach(async () => {
  memory?.dispose();
  await rm(root, { recursive: true, force: true });
});
it("limits settings by scope, exposes sources and removes overrides", async () => {
  await mkdir(dir);
  await writeFile(join(dir, ".gitignore"), "cache/");
  await writeFile(
    join(home, "settings.json"),
    JSON.stringify({ theme: "light", timelineNamesWidth: 180 }),
  );
  await writeFile(
    join(dir, "settings.json"),
    JSON.stringify({
      theme: "dark",
      timelineNamesWidth: 220,
      agent: { cwd: "untrusted" },
    }),
  );
  await writeFile(
    join(dir, "settings.local.json"),
    JSON.stringify({ timelineNamesWidth: 270 }),
  );
  memory = await WorkspaceMemory.open(root, home, () => {});
  expect(memory.inspect("theme").effective).toBe("light");
  expect(memory.inspect("agent").effective).toEqual({});
  expect(memory.inspect("timelineNamesWidth")).toEqual({
    default: 160,
    user: 180,
    workspace: 220,
    local: 270,
    effective: 270,
  });
  expect(await readFile(join(dir, ".gitignore"), "utf8")).toBe(
    "cache/\n*.local.json\n",
  );
  // @ts-expect-error Reject user-only keys from untyped callers too.
  await expect(memory.update("workspace", { theme: "dark" })).rejects.toThrow();
  await memory.update("local", { timelineNamesWidth: undefined });
  expect(memory.inspect("timelineNamesWidth").effective).toBe(220);
  expect(
    JSON.parse(await readFile(join(dir, "settings.local.json"), "utf8")),
  ).toEqual({});
  expect(Object.keys(settingsJsonSchema("workspace").properties ?? {})).toEqual(
    ["timelineNamesWidth"],
  );
});
it("uses application storage if the workspace metadata directory is unsafe", async () => {
  await symlink(home, dir);
  memory = await WorkspaceMemory.open(root, home, () => {});
  await memory.save({ selectedProject: "two" });
  memory.dispose();
  memory = await WorkspaceMemory.open(root, home, () => {});
  expect(memory.selected).toBe("two");
  await expect(readFile(join(home, "state.local.json"))).rejects.toThrow();
});
