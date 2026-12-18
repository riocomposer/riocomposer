import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";

/** One reply of the fake model: some text, then tool calls (which pi runs and answers in the next request). */
export type FakeTurn = {
  text?: string;
  tools?: { name: string; input: Record<string, unknown> }[];
};

/** A request the agent sent, kept so a test can check what it saw (a tool's result, the system prompt). */
export type FakeRequest = {
  model: string;
  system: string;
  /** The last user message's text and tool results, flattened. */
  last: string;
  body: unknown;
};

export type FakeModel = {
  baseUrl: string;
  /** The token the app's `agent.endpoint` must send; put it in the app's environment. */
  token: string;
  requests: FakeRequest[];
  /** Queues more replies. */
  script(turns: FakeTurn[]): void;
  close(): Promise<void>;
};

const OUT_OF_SCRIPT =
  "(The fake model has no more scripted replies. Add turns with fakeModel.script.)";

type Block = { type: string; text?: string; content?: unknown };

const flatten = (content: unknown): string => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return (content as Block[])
    .map((block) =>
      block.type === "text"
        ? (block.text ?? "")
        : block.type === "tool_result"
          ? flatten(block.content)
          : "",
    )
    .join("\n");
};

const readJson = async (request: IncomingMessage): Promise<unknown> => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
};

/** The Anthropic Messages events of one reply, as the streaming API sends them. */
export const replyEvents = (turn: FakeTurn, model: string): unknown[] => {
  const content: unknown[] = [];
  const events: unknown[] = [];
  let index = 0;
  if (turn.text) {
    events.push(
      {
        type: "content_block_start",
        index,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index,
        delta: { type: "text_delta", text: turn.text },
      },
      { type: "content_block_stop", index },
    );
    content.push({ type: "text", text: turn.text });
    index++;
  }
  for (const tool of turn.tools ?? []) {
    const id = `toolu_${randomUUID().replaceAll("-", "").slice(0, 24)}`;
    events.push(
      {
        type: "content_block_start",
        index,
        content_block: { type: "tool_use", id, name: tool.name, input: {} },
      },
      {
        type: "content_block_delta",
        index,
        delta: {
          type: "input_json_delta",
          partial_json: JSON.stringify(tool.input),
        },
      },
      { type: "content_block_stop", index },
    );
    content.push({ type: "tool_use", id, name: tool.name, input: tool.input });
    index++;
  }
  const stop = turn.tools?.length ? "tool_use" : "end_turn";
  return [
    {
      type: "message_start",
      message: {
        id: `msg_${randomUUID()}`,
        type: "message",
        role: "assistant",
        model,
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 10, output_tokens: 1 },
      },
    },
    ...events,
    {
      type: "message_delta",
      delta: { stop_reason: stop, stop_sequence: null },
      usage: { output_tokens: 10 },
    },
    { type: "message_stop" },
    // Not sent on the wire: the whole message, for non-streaming answers.
    { type: "__message", content, stop_reason: stop },
  ];
};

/**
 * A local Anthropic-compatible endpoint that answers with scripted replies, so
 * the agent's whole path (pi, tools, approval cards) runs without a real model.
 * Point the app's `agent.endpoint` at it (see `launchRio({ fakeModel })`).
 */
export const startFakeModel = async (
  turns: FakeTurn[] = [],
): Promise<FakeModel> => {
  const queue = [...turns];
  const requests: FakeRequest[] = [];
  const token = `fake-${randomUUID()}`;
  const server: Server = createServer(async (request, response) => {
    try {
      if (request.method !== "POST" || !request.url?.includes("/messages")) {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(
          JSON.stringify({ type: "error", error: { type: "not_found_error" } }),
        );
        return;
      }
      const body = (await readJson(request)) as {
        model?: string;
        stream?: boolean;
        system?: unknown;
        messages?: { role: string; content: unknown }[];
      };
      if (request.url.includes("count_tokens")) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(JSON.stringify({ input_tokens: 10 }));
        return;
      }
      const model = body.model ?? "claude-fake";
      requests.push({
        model,
        system: flatten(body.system),
        last: flatten(
          body.messages?.findLast((m) => m.role === "user")?.content,
        ),
        body,
      });
      const turn = queue.shift() ?? { text: OUT_OF_SCRIPT };
      const events = replyEvents(turn, model);
      const whole = events.pop() as { content: unknown; stop_reason: string };
      if (!body.stream) {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            id: `msg_${randomUUID()}`,
            type: "message",
            role: "assistant",
            model,
            content: whole.content,
            stop_reason: whole.stop_reason,
            stop_sequence: null,
            usage: { input_tokens: 10, output_tokens: 10 },
          }),
        );
        return;
      }
      response.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-cache",
        connection: "keep-alive",
      });
      for (const event of events) {
        const { type } = event as { type: string };
        response.write(`event: ${type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      response.end();
    } catch (error) {
      response.writeHead(500, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          type: "error",
          error: { type: "api_error", message: String(error) },
        }),
      );
    }
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    token,
    requests,
    script: (more) => queue.push(...more),
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
};
