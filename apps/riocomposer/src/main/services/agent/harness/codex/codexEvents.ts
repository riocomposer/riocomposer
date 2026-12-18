import type { HarnessEvent, NeutralMessage } from "../AgentHarness";

/** The Codex SDK's thread events, as far as Rio reads them. */
export type CodexItem = {
  id: string;
  type: string;
  text?: string;
  server?: string;
  tool?: string;
  arguments?: unknown;
  result?: { content?: { type: string; text?: string }[] };
  error?: { message?: string };
  status?: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number;
  message?: string;
};

export type CodexEvent = {
  type: string;
  thread_id?: string;
  item?: CodexItem;
  error?: { message?: string };
  message?: string;
};

const outputText = (item: CodexItem): string | undefined => {
  if (item.type === "command_execution") return item.aggregated_output;
  if (item.error?.message) return item.error.message;
  return item.result?.content
    ?.map((part) => (part.type === "text" ? (part.text ?? "") : "[image]"))
    .join("\n");
};

const failed = (item: CodexItem) =>
  item.status === "failed" ||
  Boolean(item.error) ||
  (item.type === "command_execution" &&
    item.exit_code !== undefined &&
    item.exit_code !== 0);

/** A tool Codex called, as Rio shows it: Rio's own tools by their name, the shell as "shell". */
const toolCall = (item: CodexItem) =>
  item.type === "command_execution"
    ? { name: "shell", arguments: { command: item.command } }
    : { name: item.tool ?? "tool", arguments: item.arguments ?? {} };

/**
 * Turns one Codex turn's events into Rio's harness events, and keeps what
 * should be remembered of the conversation (Codex's own session files are
 * not read back). One instance per turn.
 */
export class CodexTurn {
  threadId: string | undefined;
  /** The messages of this turn, for Rio's record of the conversation. */
  readonly history: NeutralMessage[] = [];
  /** Set when the turn failed. */
  error: string | undefined;
  private readonly seen = new Set<string>();
  private readonly started = new Map<string, number>();

  constructor(private readonly now: () => number = Date.now) {}

  handle(event: CodexEvent): HarnessEvent[] {
    switch (event.type) {
      case "thread.started":
        this.threadId = event.thread_id;
        return [];
      case "item.started":
      case "item.updated":
      case "item.completed":
        return event.item
          ? this.item(event.item, event.type === "item.completed")
          : [];
      case "turn.failed":
      case "error": {
        this.error = event.error?.message ?? event.message ?? "Codex stopped";
        return [];
      }
      default:
        return [];
    }
  }

  private item(item: CodexItem, done: boolean): HarnessEvent[] {
    switch (item.type) {
      case "agent_message":
      case "reasoning":
        return this.textItem(item, done);
      case "mcp_tool_call":
      case "command_execution":
        return this.toolItem(item, done);
      case "error":
        return done && item.message
          ? [{ type: "notice", message: item.message, level: "warning" }]
          : [];
      default:
        return [];
    }
  }

  private textItem(item: CodexItem, done: boolean): HarnessEvent[] {
    const message: NeutralMessage = {
      role: "assistant",
      content: [
        item.type === "reasoning"
          ? { type: "thinking", text: item.text ?? "" }
          : { type: "text", text: item.text ?? "" },
      ],
      timestamp: this.now(),
    };
    const first = !this.seen.has(item.id);
    this.seen.add(item.id);
    if (done) this.history.push(message);
    return [{ type: first ? "message_start" : "message_update", message }];
  }

  private toolItem(item: CodexItem, done: boolean): HarnessEvent[] {
    const events: HarnessEvent[] = [];
    if (!this.seen.has(item.id)) {
      this.seen.add(item.id);
      const call = toolCall(item);
      const message: NeutralMessage = {
        role: "assistant",
        content: [{ type: "toolCall", id: item.id, ...call }],
        timestamp: this.now(),
      };
      this.history.push(message);
      this.started.set(item.id, this.now());
      events.push(
        { type: "message_start", message },
        { type: "tool_start", toolCallId: item.id, args: call.arguments },
      );
    }
    if (done) {
      const started = this.started.get(item.id);
      const output = outputText(item);
      const isError = failed(item);
      this.history.push({
        role: "toolResult",
        toolCallId: item.id,
        output,
        isError,
      });
      events.push({
        type: "tool_end",
        toolCallId: item.id,
        output,
        isError,
        durationMs: started === undefined ? undefined : this.now() - started,
      });
    }
    return events;
  }
}
