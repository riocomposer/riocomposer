/** The agents that can run Rio's chats (ADR 0031). The chat looks the same whichever runs. */
export const AGENT_BACKENDS = [
  {
    id: "pi",
    name: "pi",
    description:
      "pi, in-process. Any provider pi can reach: Anthropic, OpenAI, OpenRouter and more, with pi's logins or provider keys.",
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
  {
    id: "opencode",
    name: "OpenCode",
    description:
      "OpenCode, with any provider it is set up for (OpenRouter included).",
  },
] as const;

export type AgentBackendId = (typeof AGENT_BACKENDS)[number]["id"];

export const DEFAULT_AGENT_BACKEND: AgentBackendId = "pi";
