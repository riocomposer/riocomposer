import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import { riocomposerHome } from "../main/paths";
import type { McpConnection } from "../main/services/mcp/McpEndpoint";

export const NOT_SERVING =
  'Rio is not serving MCP. Open Rio and turn it on in its settings: "mcp": { "enabled": true }.';

const readConnection = async (
  home: string,
): Promise<McpConnection | undefined> => {
  try {
    return JSON.parse(await readFile(join(home, "mcp.json"), "utf8"));
  } catch {
    return undefined;
  }
};

/**
 * `rio mcp`: an MCP server on stdio that passes every message to the running
 * app's endpoint (ADR 0030). It reads the address and token from the
 * owner-only `mcp.json` when it first needs them and again after a failure,
 * so it can start before Rio and outlive a restart of it.
 */
export const runMcpBridge = async (home = riocomposerHome): Promise<number> => {
  const local = new StdioServerTransport();
  let remote: StreamableHTTPClientTransport | undefined;

  const connect = async () => {
    const connection = await readConnection(home);
    if (!connection) throw new Error(NOT_SERVING);
    const transport = new StreamableHTTPClientTransport(
      new URL(connection.url),
      {
        requestInit: {
          headers: { authorization: `Bearer ${connection.token}` },
        },
      },
    );
    transport.onmessage = (message) => void local.send(message);
    transport.onerror = () => {};
    await transport.start();
    return transport;
  };

  const forward = async (message: JSONRPCMessage) => {
    for (const attempt of [1, 2]) {
      try {
        remote ??= await connect();
        await remote.send(message);
        return;
      } catch (error) {
        await remote?.close().catch(() => {});
        remote = undefined;
        if (attempt === 2 || (error as Error).message === NOT_SERVING) {
          if ("id" in message && "method" in message)
            await local.send({
              jsonrpc: "2.0",
              id: message.id,
              error: {
                code: -32000,
                message:
                  (error as Error).message === NOT_SERVING
                    ? NOT_SERVING
                    : `Could not reach Rio: ${(error as Error).message}`,
              },
            });
          return;
        }
      }
    }
  };

  local.onmessage = (message) => void forward(message);
  await local.start();
  await new Promise<void>((resolve) => {
    local.onclose = () => resolve();
    process.stdin.on("end", () => resolve());
  });
  await remote?.close().catch(() => {});
  return 0;
};
