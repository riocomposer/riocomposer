import { randomBytes, timingSafeEqual } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { CommandRouter } from "@riocomposer/core";
import { z } from "zod";
import {
  createGateway,
  GATEWAY_TEXT,
  type GatewayResult,
} from "../commands/gateway";

const HOST = "127.0.0.1";
const PATH = "/mcp";

/** What `<RIOCOMPOSER_HOME>/mcp.json` holds: how a local client reaches the endpoint. Only its owner can read it. */
export type McpConnection = { url: string; token: string; pid: number };

export type McpEndpointOptions = {
  /** Serves Rio's gateway to agents outside the app; not needed with `createServer`. */
  router?: CommandRouter;
  /** Where the connection file is written; none for an endpoint Rio only hands to its own agent. */
  file?: string;
  /** The tools to serve; Rio's gateway for agents outside the app when unset. */
  createServer?: () => McpServer;
  /** 0 picks a free port. */
  port?: number;
  version: string;
};

const sameSecret = (given: string, expected: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
};

const toolResult = (result: GatewayResult) => ({
  content: [
    { type: "text" as const, text: result.text },
    ...result.images.map((image) => ({
      type: "image" as const,
      data: image.data,
      mimeType: image.mimeType,
    })),
  ],
  isError: result.isError,
});

/**
 * Rio's commands for agents outside the app, over MCP (ADR 0030): the same
 * three gateway tools the in-app agent has, through the same router, so the
 * same approval cards. Off unless `mcp.enabled`. It listens on 127.0.0.1
 * only, wants the token from the owner-only connection file on every
 * request, and refuses anything a browser sends (an Origin header) or that
 * names another host, which is how a web page would try to reach it.
 */
export class McpEndpoint {
  private server: Server | undefined;
  private connection: McpConnection | undefined;

  constructor(private readonly options: McpEndpointOptions) {}

  get url(): string | undefined {
    return this.connection?.url;
  }

  async start(): Promise<McpConnection> {
    if (this.connection) return this.connection;
    const token = randomBytes(32).toString("base64url");
    const server = createServer((req, res) => {
      void this.handle(req, res, token);
    });
    // An agent's call can wait on an approval card for as long as the person takes.
    server.requestTimeout = 0;
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(this.options.port ?? 0, HOST, () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    this.server = server;
    this.connection = {
      url: `http://${HOST}:${port}${PATH}`,
      token,
      pid: process.pid,
    };
    const { file } = this.options;
    if (file) {
      const temporary = `${file}.${process.pid}.tmp`;
      await writeFile(
        temporary,
        `${JSON.stringify(this.connection, null, 2)}\n`,
        { mode: 0o600 },
      );
      await rename(temporary, file);
    }
    return this.connection;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = undefined;
    this.connection = undefined;
    if (!server) return;
    if (this.options.file) await rm(this.options.file, { force: true });
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private refuse(res: ServerResponse, status: number, message: string) {
    res.writeHead(status, { "content-type": "text/plain" }).end(message);
  }

  private async handle(
    req: IncomingMessage,
    res: ServerResponse,
    token: string,
  ): Promise<void> {
    const port = (this.server?.address() as AddressInfo | null)?.port;
    const host = req.headers.host;
    if (host !== `${HOST}:${port}` && host !== `localhost:${port}`)
      return this.refuse(res, 403, "Wrong host.");
    if (req.headers.origin !== undefined)
      return this.refuse(res, 403, "Browsers may not call Rio.");
    if (new URL(req.url ?? "/", `http://${host}`).pathname !== PATH)
      return this.refuse(res, 404, "Not found.");
    const auth = req.headers.authorization ?? "";
    if (!auth.startsWith("Bearer ") || !sameSecret(auth.slice(7), token))
      return this.refuse(res, 401, "Missing or wrong token.");

    // Stateless: a fresh server and transport per request, nothing to clean up.
    const mcp = this.options.createServer?.() ?? this.createServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
      void mcp.close();
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch (error) {
      if (!res.headersSent)
        this.refuse(
          res,
          500,
          error instanceof Error ? error.message : String(error),
        );
    }
  }

  private createServer(): McpServer {
    const { router } = this.options;
    if (!router) throw new Error("The MCP endpoint has no tools to serve");
    const gateway = createGateway(router, {
      kind: "agent",
      agent: "mcp",
    });
    const server = new McpServer(
      { name: "rio", version: this.options.version },
      {
        instructions:
          "Rio is a video editor. Everything it can do is a command: list them with list_commands, run one with run_command, and propose several changes for the person to approve with propose. Commands that change their work wait for the person to click OK in Rio.",
      },
    );
    server.registerTool(
      "list_commands",
      {
        description: GATEWAY_TEXT.list,
        inputSchema: { filter: z.string().optional() },
      },
      async ({ filter }) => ({
        content: [{ type: "text", text: await gateway.list(filter) }],
      }),
    );
    server.registerTool(
      "run_command",
      {
        description: GATEWAY_TEXT.run,
        inputSchema: {
          id: z.string(),
          args: z
            .record(z.string(), z.unknown())
            .optional()
            .describe("The command's arguments."),
        },
      },
      async ({ id, args }) => toolResult(await gateway.run(id, args)),
    );
    server.registerTool(
      "propose",
      {
        description: GATEWAY_TEXT.propose,
        inputSchema: {
          title: z.string(),
          actions: z.array(
            z.object({
              command: z.string(),
              args: z.record(z.string(), z.unknown()).optional(),
              why: z.string().optional(),
            }),
          ),
        },
      },
      async ({ title, actions }) =>
        toolResult(await gateway.propose(title, actions)),
    );
    return server;
  }
}
