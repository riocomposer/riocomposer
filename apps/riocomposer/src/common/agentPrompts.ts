export type ResolvedPrompt = {
  id: string;
  label: string;
  prompt: string;
  placement: "message" | "system";
};

/** A piece of the agent's system prompt, from a view's system prompt. */
export type SystemSection = { id: string; text: string };

/** A prompt named by id with its data; the host renders it, so only catalogued wording reaches the agent. */
export type PromptRef = { promptId: string; values?: Record<string, string> };

const OPEN = "<riocomposer-prompt";
const CLOSE = "</riocomposer-prompt>";
const BLOCK =
  /<riocomposer-prompt label="([^"]*)">[\s\S]*?<\/riocomposer-prompt>\n*/g;

/** Wraps the prompts in front of a message, in a form the transcript can fold back into chips. */
export const withPrompts = (
  text: string,
  prompts: ResolvedPrompt[],
): string => {
  if (prompts.length === 0) return text;
  const blocks = prompts.map(
    (a) =>
      `${OPEN} label="${a.label.replace(/"/g, "'").replace(/\n/g, " ")}">\n${a.prompt.replaceAll(CLOSE, "")}\n${CLOSE}`,
  );
  return `${blocks.join("\n")}\n\n${text}`;
};

/** Splits a user message into what the person typed and the labels of what was attached to it. */
export const splitPrompts = (
  text: string,
): { text: string; labels: string[] } => {
  const labels: string[] = [];
  const rest = text.replace(BLOCK, (_, label: string) => {
    labels.push(label);
    return "";
  });
  return { text: labels.length > 0 ? rest.trimStart() : text, labels };
};
