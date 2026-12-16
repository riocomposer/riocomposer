import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RenderRequest } from "@riocomposer/sdk/host";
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

  it("needs the app to render", async () => {
    await run(dir, "new", "workspace", "ws");
    expect(await run(join(dir, "ws"), "render")).toBe(2);
    expect(output.join("")).toContain("runs inside the app");
  });

  it("renders and snapshots through the app's renderer", async () => {
    await run(dir, "new", "workspace", "ws");
    const ws = join(dir, "ws");
    await run(ws, "new", "project", "demo");
    expect(await readFile(join(ws, ".gitignore"), "utf8")).toBe("renders/\n");
    const requests: RenderRequest[] = [];
    const render = async (request: RenderRequest) => {
      requests.push(request);
      const output = request.output;
      return output.kind === "video"
        ? { frames: 30, ms: 500, codec: "avc", warnings: [] }
        : {
            frames: output.times.length,
            ms: 10,
            pictures: output.times.map((time) => ({
              time,
              png: new Uint8Array([1, 2, 3]),
            })),
            warnings: [],
          };
    };
    const cli = (...args: string[]) =>
      runCli(args, {
        cwd: ws,
        out: (s) => output.push(s),
        err: (s) => output.push(s),
        render,
      });

    expect(await cli("render", "--from", "1", "--to", "2")).toBe(0);
    expect(requests[0]?.output).toEqual({
      kind: "video",
      path: join(ws, "projects/demo/renders/demo.mp4"),
      from: 1,
      to: 2,
    });
    expect((requests[0]?.project as { name: string }).name).toBe("demo");

    expect(await cli("snapshot", "--at", "0.5,1", "-o", "shots/f")).toBe(0);
    expect(requests[1]?.output).toEqual({
      kind: "frames",
      times: [0.5, 1],
      maxWidth: undefined,
    });
    expect((await stat(join(ws, "shots/f-1.png"))).size).toBe(3);
    expect((await stat(join(ws, "shots/f-2.png"))).size).toBe(3);
  });
});
