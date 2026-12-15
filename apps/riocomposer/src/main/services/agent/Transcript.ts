import type { ChatMessage, ChatPart } from "@riocomposer/sdk";
import type { HarnessEvent, NeutralMessage } from "./harness/AgentHarness";

type ToolPart = Extract<ChatPart, { type: "toolCall" }>;
type ContentMessage = Extract<NeutralMessage, { role: "user" | "assistant" }>;

/**
 * Projects a harness's event stream into a serializable list of ChatMessages.
 * The host owns this so every UI (and a future remote UI) renders the same
 * thing, whichever harness runs the agent.
 */
export class Transcript {
  private messages: ChatMessage[] = [];
  private toolParts = new Map<
    string,
    { part: ToolPart; message: ChatMessage }
  >();
  private counter = 0;

  constructor(
    private readonly onMessageChanged: (message: ChatMessage) => void,
  ) {}

  get all(): ChatMessage[] {
    return this.messages;
  }

  reset(history: NeutralMessage[]): void {
    this.messages = [];
    this.toolParts.clear();
    for (const message of history) {
      if (message.role === "toolResult") {
        this.applyToolResult(
          message.toolCallId,
          message.output,
          message.isError,
          undefined,
          false,
        );
      } else {
        this.startMessage(message, false);
      }
    }
  }

  apply(event: HarnessEvent): void {
    switch (event.type) {
      case "message_start":
        if (event.message.role !== "toolResult")
          this.startMessage(event.message, true);
        break;
      case "message_update": {
        const { message } = event;
        if (message.role === "toolResult") break;
        const current = this.messages.at(-1);
        if (current && current.role === message.role) {
          this.fillParts(current, message);
          this.onMessageChanged(current);
        }
        break;
      }
      case "tool_start":
        this.updateTool(event.toolCallId, (part) => {
          part.status = "running";
          part.args = event.args ?? part.args;
        });
        break;
      case "tool_update":
        this.updateTool(event.toolCallId, (part) => {
          part.output = event.output ?? part.output;
        });
        break;
      case "tool_end":
        this.applyToolResult(
          event.toolCallId,
          event.output,
          event.isError,
          event.durationMs,
          true,
        );
        break;
    }
  }

  private startMessage(message: ContentMessage, notify: boolean): void {
    const chat: ChatMessage = {
      id: `m${this.counter++}`,
      role: message.role,
      parts: [],
      timestamp: message.timestamp ?? Date.now(),
    };
    this.fillParts(chat, message);
    this.messages.push(chat);
    if (notify) this.onMessageChanged(chat);
  }

  private fillParts(chat: ChatMessage, message: ContentMessage): void {
    chat.parts = message.content.map((item): ChatPart => {
      if (item.type !== "toolCall") return item;
      const existing = this.toolParts.get(item.id);
      if (existing) {
        existing.part.args = item.arguments;
        existing.message = chat;
        return existing.part;
      }
      const part: ToolPart = {
        type: "toolCall",
        toolCallId: item.id,
        toolName: item.name,
        args: item.arguments,
        status: "pending",
      };
      this.toolParts.set(item.id, { part, message: chat });
      return part;
    });
    if (message.error) chat.error = message.error;
  }

  private applyToolResult(
    toolCallId: string,
    output: string | undefined,
    isError: boolean | undefined,
    durationMs: number | undefined,
    notify: boolean,
  ): void {
    const entry = this.toolParts.get(toolCallId);
    if (!entry) return;
    entry.part.status = isError ? "error" : "done";
    entry.part.output = output ?? entry.part.output;
    entry.part.durationMs = durationMs ?? entry.part.durationMs;
    if (notify) this.onMessageChanged(entry.message);
  }

  private updateTool(
    toolCallId: string,
    update: (part: ToolPart) => void,
  ): void {
    const entry = this.toolParts.get(toolCallId);
    if (!entry) return;
    update(entry.part);
    this.onMessageChanged(entry.message);
  }
}
