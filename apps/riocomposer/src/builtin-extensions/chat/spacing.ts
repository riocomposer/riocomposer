import type { ChatMessage, ChatPart } from "@riocomposer/sdk";

const visible = (part: ChatPart) =>
  (part.type !== "text" && part.type !== "thinking") || !!part.text.trim();

export function visibleMessages(messages: ChatMessage[]) {
  const result: ChatMessage[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      result.push(message);
      continue;
    }
    const parts = message.parts.every(visible)
      ? message.parts
      : message.parts.filter(visible);
    if (parts.length || message.error)
      result.push(parts === message.parts ? message : { ...message, parts });
  }
  return result;
}

const activity = (part?: ChatPart) =>
  part?.type === "toolCall" || part?.type === "thinking";

export const partGap = (previous?: ChatPart, current?: ChatPart) =>
  activity(previous) && activity(current) ? "mt-2" : "mt-4";

export function spacing(
  previous: ChatMessage | undefined,
  current: ChatMessage,
) {
  if (!previous) return "";
  if (previous.role !== current.role || current.role === "user") return "mt-6";
  return partGap(
    previous.error ? undefined : previous.parts.at(-1),
    current.parts[0],
  );
}
