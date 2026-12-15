import type {
  HarnessEvent,
  NeutralContent,
  NeutralMessage,
} from "../AgentHarness";

type PiContent =
  | { type: "text"; text: string }
  | { type: "thinking"; thinking: string }
  | { type: "toolCall"; id: string; name: string; arguments: unknown }
  | { type: "image"; data: string; mimeType: string };

export type PiMessage = {
  role: string;
  content?: string | PiContent[];
  timestamp?: number;
  toolCallId?: string;
  isError?: boolean;
  stopReason?: string;
  errorMessage?: string;
};

export const resultText = (result: unknown): string | undefined => {
  if (typeof result === "string") return result;
  const content = (result as { content?: unknown })?.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return undefined;
  return content
    .map((part: { type?: string; text?: string }) =>
      part.type === "text" ? (part.text ?? "") : "[image]",
    )
    .join("\n");
};

const toContent = (content: PiMessage["content"]): NeutralContent[] =>
  (typeof content === "string"
    ? [{ type: "text" as const, text: content }]
    : (content ?? [])
  ).flatMap((item): NeutralContent[] => {
    switch (item.type) {
      case "text":
        return [{ type: "text", text: item.text }];
      case "thinking":
        return [{ type: "thinking", text: item.thinking }];
      case "image":
        return [{ type: "image", data: item.data, mimeType: item.mimeType }];
      case "toolCall":
        return [
          {
            type: "toolCall",
            id: item.id,
            name: item.name,
            arguments: item.arguments,
          },
        ];
      default:
        return [];
    }
  });

/** Pi's custom roles (bash executions, compaction summaries, …) are not shown. */
export const toNeutralMessage = (
  message: PiMessage,
): NeutralMessage | undefined => {
  if (message.role === "toolResult") {
    if (!message.toolCallId) return undefined;
    return {
      role: "toolResult",
      toolCallId: message.toolCallId,
      output: resultText(message),
      isError: message.isError,
    };
  }
  if (message.role !== "user" && message.role !== "assistant") return undefined;
  return {
    role: message.role,
    content: toContent(message.content),
    timestamp: message.timestamp,
    error:
      message.stopReason === "error" && message.errorMessage
        ? message.errorMessage
        : undefined,
  };
};

/** Translates one pi AgentSessionEvent; returns undefined for events the UI ignores. */
export const toHarnessEvent = (event: {
  type: string;
  [key: string]: unknown;
}): HarnessEvent | undefined => {
  switch (event.type) {
    case "agent_start":
      return { type: "run_start" };
    case "agent_settled":
      return { type: "run_settled" };
    case "auto_retry_start":
      return {
        type: "notice",
        message: `Retrying (${event.attempt}/${event.maxAttempts}): ${event.errorMessage}`,
        level: "warning",
      };
    case "message_start":
    case "message_update":
    case "message_end": {
      const message = toNeutralMessage(event.message as PiMessage);
      if (!message || message.role === "toolResult") return undefined;
      return {
        type:
          event.type === "message_start" ? "message_start" : "message_update",
        message,
      };
    }
    case "tool_execution_start":
      return {
        type: "tool_start",
        toolCallId: event.toolCallId as string,
        args: event.args,
      };
    case "tool_execution_update":
      return {
        type: "tool_update",
        toolCallId: event.toolCallId as string,
        output: resultText(event.partialResult),
      };
    case "tool_execution_end":
      return {
        type: "tool_end",
        toolCallId: event.toolCallId as string,
        output: resultText(event.result),
        isError: Boolean(event.isError),
        durationMs: event.durationMs as number | undefined,
      };
    default:
      return undefined;
  }
};
