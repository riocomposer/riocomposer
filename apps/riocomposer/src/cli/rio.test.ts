import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runCli } from "./rio";

let dir: string;
let output: string[];
const run = (cwd: string, ...args: string[]) =>
  runCli(args, { cwd, out: (s) => output.push(s), err: (s) => output.push(s) });

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "rio-cli-"));
  output = [];
});
afterEach(() => rm(dir, { recursive: true, force: true }));

describe("rio", () => {
  it("creates, checks and prints a project", async () => {
    expect(await run(dir, "new", "workspace", "ws")).toBe(0);
    const ws = join(dir, "ws");
    expect(await run(ws, "new", "project", "demo", "--fps", "24")).toBe(0);
    expect(await run(ws, "check")).toBe(0);
    output = [];
    expect(
      await run(join(ws, "projects", "demo"), "timeline", "--at", "1"),
    ).toBe(0);
    expect(output.join("\n")).toContain("at 1s (frame 24)");
  });

  it("exits 1 when a project has errors", async () => {
    await run(dir, "new", "workspace", "ws");
    const ws = join(dir, "ws");
    await run(ws, "new", "project", "demo");
    await writeFile(
      join(ws, "projects/demo/timelines/main.rio.json"),
      "{ broken",
    );
    expect(await run(ws, "check")).toBe(1);
  });

  it("says when it is not in a workspace", async () => {
    expect(await run(dir, "check")).toBe(2);
    expect(output.join("")).toContain("not inside a Rio workspace");
  });
});
