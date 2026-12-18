import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { copyWorkspace, examplesDir, RioApp } from "@riocomposer/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let app: RioApp;
let file: string;
let home: string;
let client: Client;

const connection = () =>
  JSON.parse(readFileSync(join(home, "mcp.json"), "utf8")) as {
    url: string;
    token: string;
  };

const waitFor = <T>(probe: () => T | undefined, what: string) =>
  waitUntil(probe, what);

const waitUntil = async <T>(probe: () => T | undefined, what: string) => {
  for (let i = 0; i < 100; i++) {
    try {
      const value = probe();
      if (value) return value;
    } catch {}
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Timed out waiting for ${what}.`);
};

beforeAll(async () => {
  const workspace = copyWorkspace(examplesDir(), { projects: ["html-clips"] });
  file = join(workspace, "projects/html-clips/timelines/main.rio.json");
  app = await RioApp.launch({
    workspace,
    settings: { mcp: { enabled: true } },
  });
  home = app.home as string;
  await app.run("rio.selectProject", { name: "html-clips" });
  await app.whenIdle();
  await waitFor(connection, "mcp.json");
  // What Claude Code does with `"command": "rio", "args": ["mcp"]`.
  client = new Client({ name: "e2e", version: "1" });
  await client.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [join(import.meta.dirname, "../bin/rio.js"), "mcp"],
      env: { ...process.env, RIOCOMPOSER_HOME: home } as Record<string, string>,
    }),
  );
});
afterAll(async () => {
  await client?.close();
  await app?.close();
});

const markers = () =>
  (JSON.parse(readFileSync(file, "utf8")) as { markers?: { id: string }[] })
    .markers ?? [];

/** Outside agents' cards, which show without a chat or a model. */
const requests = { role: "region", name: "Agent requests" } as const;

const textOf = (result: unknown) =>
  (result as { content: { type: string; text?: string }[] }).content
    .filter((c) => c.type === "text")
    .map((c) => c.text)
    .join("\n");

describe("the MCP endpoint", () => {
  it("writes its address and token where only the user can read them", () => {
    expect(statSync(join(home, "mcp.json")).mode & 0o777).toBe(0o600);
    expect(connection().url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/mcp$/);
  });

  it("refuses calls without the token, and calls from browsers", async () => {
    const { url, token } = connection();
    const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" });
    const headers = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    expect((await fetch(url, { method: "POST", headers, body })).status).toBe(
      401,
    );
    expect(
      (
        await fetch(url, {
          method: "POST",
          headers: {
            ...headers,
            authorization: `Bearer ${token}`,
            origin: "https://example.com",
          },
          body,
        })
      ).status,
    ).toBe(403);
  });

  it("offers the gateway: list, run, propose", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "list_commands",
      "propose",
      "run_command",
    ]);
    const list = textOf(
      await client.callTool({
        name: "list_commands",
        arguments: { filter: "marker" },
      }),
    );
    expect(list).toContain("timeline.addMarker");
    expect(list).toContain("asks the user to approve first");
  });

  it("runs reads at once, with pictures", async () => {
    const result = (await client.callTool({
      name: "run_command",
      arguments: { id: "rio.look", args: { at: [1], width: 320 } },
    })) as { content: { type: string; mimeType?: string }[] };
    expect(result.content.map((c) => c.type)).toEqual(["text", "image"]);
    expect(result.content[1]?.mimeType).toBe("image/png");
  });

  it("checks arguments before anything runs", async () => {
    const result = await client.callTool({
      name: "run_command",
      arguments: { id: "timeline.addMarker", args: { at: -1 } },
    });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("Wrong arguments for timeline.addMarker");
  });

  it("waits for the person's OK before it changes their work", async () => {
    const call = client.callTool({
      name: "run_command",
      arguments: { id: "timeline.addMarker", args: { at: 2 } },
    });
    const ok = { role: "button", name: "OK", in: requests } as const;
    for (let i = 0; i < 50 && !(await app.inspect(ok)).found; i++)
      await new Promise((done) => setTimeout(done, 100));
    expect(markers()).toEqual([]);
    await app.click(ok);
    expect(textOf(await call)).toContain("m1");
    expect(markers()).toMatchObject([{ id: "m1", at: 2 }]);
  });

  it("changes nothing when the person cancels", async () => {
    const call = client.callTool({
      name: "run_command",
      arguments: { id: "timeline.removeMarker", args: { markerId: "m1" } },
    });
    const cancel = { role: "button", name: "Cancel", in: requests } as const;
    for (let i = 0; i < 50 && !(await app.inspect(cancel)).found; i++)
      await new Promise((done) => setTimeout(done, 100));
    await app.click(cancel);
    expect(textOf(await call)).toContain("declined");
    expect(markers()).toHaveLength(1);
  });
});
