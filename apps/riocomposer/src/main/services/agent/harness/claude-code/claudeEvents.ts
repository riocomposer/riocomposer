import type {
  HarnessEvent,
  NeutralContent,
  NeutralMessage,
} from "../AgentHarness";

/** The MCP server name Rio's tools are served under; Claude Code calls them `mcp__rio__<name>`. */
export const RIO_SERVER = "rio";
const TOOL_PREFIX = `mcp__${RIO_SERVER}__`;

/** Rio's tool names, as every other backend shows them. */
export const toolName = (name: string): string =>
  name.startsWith(TOOL_PREFIX) ? name.slice(TOOL_PREFIX.length) : name;

/** The Anthropic content blocks the SDK's messages carry, as far as Rio reads them. */
type Block = {
  type: string;
  text?: string;
  thinking?: string;
  id?: string;
  name?: string;
  input?: unknown;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
  source?: { type?: string; data?: string; media_type?: string };
};

type ApiMessage = { id?: string; role?: string; content?: string | Block[] };

/** The SDK messages Rio reads; everything else is ignored. */
export type ClaudeMessage = {
  type: string;
  subtype?: string;
  session_id?: string;
  parent_tool_use_id?: string | null;
  message?: ApiMessage;
  event?: {
    type: string;
    index?: number;
    message?: ApiMessage;
    content_block?: Block;
    delta?: {
      type: string;
      text?: string;
      thinking?: string;
      partial_json?: string;
    };
  };
  is_error?: boolean;
  result?: string;
  errors?: string[];
  error?: unknown;
  attempt?: number;
  max_retries?: number;
};

const toContent = (block: Block): NeutralContent | undefined => {
  switch (block.type) {
    case "text":
      return { type: "text", text: block.text ?? "" };
    case "thinking":
      return { type: "thinking", text: block.thinking ?? "" };
    case "tool_use":
      return {
        type: "toolCall",
        id: block.id ?? "",
        name: toolName(block.name ?? ""),
        arguments: block.input ?? {},
      };
    case "image":
      return block.source?.type === "base64" && block.source.data
        ? {
            type: "image",
            data: block.source.data,
            mimeType: block.source.media_type ?? "image/png",
          }
        : undefined;
    default:
      return undefined;
  }
};

const blocksOf = (content: ApiMessage["content"]): Block[] =>
  typeof content === "string"
    ? [{ type: "text", text: content }]
    : Array.isArray(content)
      ? content
      : [];

/** A tool result's text, with pictures shown as "[image]". */
export const toolResultText = (content: unknown): string | undefined => {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return (content as Block[])
    .map((part) => (part.type === "text" ? (part.text ?? "") : "[image]"))
    .join("\n");
};

const toolResults = (blocks: Block[]): NeutralMessage[] =>
  blocks.flatMap((block): NeutralMessage[] =>
    block.type === "tool_result" && block.tool_use_id
      ? [
          {
            role: "toolResult",
            toolCallId: block.tool_use_id,
            output: toolResultText(block.content),
            isError: Boolean(block.is_error),
          },
        ]
      : [],
  );

/**
 * A stored conversation (the SDK's `getSessionMessages`) as neutral messages.
 * Claude Code stores one entry per content block, so entries of one API
 * message are merged back into one.
 */
export const historyToNeutral = (
  entries: { type: string; message: unknown; parent_tool_use_id?: unknown }[],
): NeutralMessage[] => {
  const out: NeutralMessage[] = [];
  let lastAssistantId: string | undefined;
  for (const entry of entries) {
    if (entry.parent_tool_use_id) continue;
    const message = entry.message as ApiMessage | undefined;
    if (!message) continue;
    const blocks = blocksOf(message.content);
    if (entry.type === "assistant") {
      const content = blocks.flatMap((b) => toContent(b) ?? []);
      const previous = out.at(-1);
      if (
        message.id &&
        message.id === lastAssistantId &&
        previous?.role === "assistant"
      ) {
        previous.content.push(...content);
      } else {
        out.push({ role: "assistant", content });
      }
      lastAssistantId = message.id;
      continue;
    }
    if (entry.type !== "user") continue;
    lastAssistantId = undefined;
    const results = toolResults(blocks);
    if (results.length > 0) {
      out.push(...results);
      continue;
    }
    const content = blocks.flatMap((b) => toContent(b) ?? []);
    if (content.length > 0) out.push({ role: "user", content });
  }
  return out;
};

type Snapshot = {
  apiId?: string;
  message: {
    role: "assistant";
    content: NeutralContent[];
    timestamp?: number;
    error?: string;
  };
  /** Tool input JSON as it streams in, by block index. */
  json: Map<number, string>;
  /** Content positions by block index. */
  slots: Map<number, number>;
};

/**
 * Turns the SDK's message stream into Rio's harness events: streamed
 * assistant snapshots, tool starts and ends, and the end of a run. One
 * instance per query.
 */
export class ClaudeStream {
  private snapshot: Snapshot | undefined;
  private readonly started = new Map<string, number>();
  sessionId: string | undefined;

  constructor(private readonly now: () => number = Date.now) {}

  handle(message: ClaudeMessage): HarnessEvent[] {
    if (message.session_id) this.sessionId = message.session_id;
    if (message.parent_tool_use_id) return [];
    switch (message.type) {
      case "stream_event":
        return this.streamEvent(message.event);
      case "assistant":
        return this.assistant(message);
      case "user":
        return this.user(message);
      case "result":
        return this.result(message);
      case "system":
        return message.subtype === "api_retry"
          ? [
              {
                type: "notice",
                message: `Retrying (${message.attempt ?? "?"}/${message.max_retries ?? "?"})`,
                level: "warning",
              },
            ]
          : [];
      default:
        return [];
    }
  }

  private streamEvent(event: ClaudeMessage["event"]): HarnessEvent[] {
    if (!event) return [];
    if (event.type === "message_start") {
      this.snapshot = {
        apiId: event.message?.id,
        message: { role: "assistant", content: [], timestamp: this.now() },
        json: new Map(),
        slots: new Map(),
      };
      return [{ type: "message_start", message: this.copy() }];
    }
    const snapshot = this.snapshot;
    if (!snapshot || event.index === undefined) return [];
    const { content } = snapshot.message;
    if (event.type === "content_block_start" && event.content_block) {
      const item = toContent(event.content_block);
      if (!item) return [];
      if (item.type === "toolCall") {
        item.arguments = {};
        snapshot.json.set(event.index, "");
      }
      snapshot.slots.set(event.index, content.length);
      content.push(item);
      return [this.update()];
    }
    const slot = snapshot.slots.get(event.index);
    const item = slot === undefined ? undefined : content[slot];
    if (!item) return [];
    if (event.type === "content_block_delta" && event.delta) {
      const { delta } = event;
      if (delta.type === "text_delta" && item.type === "text")
        item.text += delta.text ?? "";
      else if (delta.type === "thinking_delta" && item.type === "thinking")
        item.text += delta.thinking ?? "";
      else if (delta.type === "input_json_delta") {
        snapshot.json.set(
          event.index,
          (snapshot.json.get(event.index) ?? "") + (delta.partial_json ?? ""),
        );
        return [];
      } else return [];
      return [this.update()];
    }
    if (event.type === "content_block_stop" && item.type === "toolCall") {
      const json = snapshot.json.get(event.index);
      if (json) item.arguments = parseJson(json);
      return [this.update(), ...this.startTool(item.id, item.arguments)];
    }
    return [];
  }

  /** The complete message, after its stream events (or alone, without them). */
  private assistant(message: ClaudeMessage): HarnessEvent[] {
    const api = message.message;
    const blocks = blocksOf(api?.content);
    const events: HarnessEvent[] = [];
    const streamed = this.snapshot && api?.id && this.snapshot.apiId === api.id;
    if (!streamed) {
      this.snapshot = {
        apiId: api?.id,
        message: {
          role: "assistant",
          content: blocks.flatMap((b) => toContent(b) ?? []),
          timestamp: this.now(),
        },
        json: new Map(),
        slots: new Map(),
      };
      events.push({ type: "message_start", message: this.copy() });
    }
    const snapshot = this.snapshot;
    if (!snapshot) return events;
    if (streamed) {
      for (const block of blocks) {
        const item = snapshot.message.content.find(
          (c) => c.type === "toolCall" && c.id === block.id,
        );
        if (block.type === "tool_use" && item?.type === "toolCall")
          item.arguments = block.input ?? item.arguments;
      }
    }
    if (message.error) {
      snapshot.message.error = errorText(message.error);
      events.push(this.update());
    }
    for (const block of blocks) {
      if (block.type === "tool_use" && block.id)
        events.push(...this.startTool(block.id, block.input));
    }
    return events;
  }

  private user(message: ClaudeMessage): HarnessEvent[] {
    return toolResults(blocksOf(message.message?.content)).flatMap(
      (result): HarnessEvent[] => {
        if (result.role !== "toolResult") return [];
        const started = this.started.get(result.toolCallId);
        this.started.delete(result.toolCallId);
        return [
          {
            type: "tool_end",
            toolCallId: result.toolCallId,
            output: result.output,
            isError: Boolean(result.isError),
            durationMs:
              started === undefined ? undefined : this.now() - started,
          },
        ];
      },
    );
  }

  private result(message: ClaudeMessage): HarnessEvent[] {
    this.snapshot = undefined;
    if (!message.is_error) return [{ type: "run_settled" }];
    const why =
      message.errors?.join("\n") ||
      message.result ||
      message.subtype ||
      "Claude Code stopped with an error";
    return [
      { type: "notice", message: why, level: "error" },
      { type: "run_settled" },
    ];
  }

  private startTool(id: string, args: unknown): HarnessEvent[] {
    if (this.started.has(id)) return [];
    this.started.set(id, this.now());
    return [{ type: "tool_start", toolCallId: id, args }];
  }

  private update(): HarnessEvent {
    return { type: "message_update", message: this.copy() };
  }

  private copy(): NeutralMessage {
    const message = this.snapshot?.message;
    return message
      ? { ...message, content: message.content.map((c) => ({ ...c })) }
      : { role: "assistant", content: [] };
  }
}

const parseJson = (json: string): unknown => {
  try {
    return JSON.parse(json);
  } catch {
    return {};
  }
};

const errorText = (error: unknown): string =>
  typeof error === "string"
    ? error
    : error instanceof Error
      ? error.message
      : JSON.stringify(error);
