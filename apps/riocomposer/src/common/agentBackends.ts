/** The agents that can run Rio's chats (ADR 0031). The chat looks the same whichever runs. */
export const AGENT_BACKENDS = [
  {
    id: "pi",
    name: "pi",
    description:
      "pi, in-process: any model from any provider pi can reach (OpenRouter, OpenAI, Google, …). Connect providers from the model picker.",
  },
  {
    id: "claude-code",
    name: "Claude Code",
    description:
      "Claude Code through the Claude Agent SDK, with your Claude Code login or an Anthropic API key.",
  },
  {
    id: "codex",
    name: "Codex",
    description: "OpenAI Codex through its SDK, with your Codex login.",
  },
] as const;

export type AgentBackendId = (typeof AGENT_BACKENDS)[number]["id"];

export const DEFAULT_AGENT_BACKEND: AgentBackendId = "pi";
