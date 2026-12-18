# 0031. The chat runs on one of three agent backends; the UI knows none of them

- Status: Proposed
- Date: 2026-12-18

## Context
Rio's in-app agent ran on pi only. Pi is a good harness, but the agent Rio most needs is one the user already pays for, and a Claude subscription is only allowed inside Anthropic's own products. The Claude Agent SDK docs say: "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK." Some users will want Codex, on a ChatGPT plan. Others will want any model at all, OpenRouter included.

The chat UI had started to know its backend: the in-app agent's caller id was the literal `"pi"`, the setup screen spoke of pi's logins, and prompts were tagged `runtime: "pi"`.

## Decision
- **`agent.backend` chooses the backend:** `"pi"` (default), `"claude-code"` or `"codex"`. Changing it reopens the chats on the new one. Each backend has its own options in settings: `agent.model` and `agent.endpoint` for pi, `agent.claudeCode` and `agent.codex` for the others.
- **The UI imports no backend.** Everything the chat shows comes through the host contract as neutral data:
  - transcript and events (`ChatMessage`, `AgentEvent`);
  - `AgentState.backend` and `setupHint`;
  - models (`AgentModel.backend` says whose a model is);
  - `connect()`, which lets the backend help the user get a model.

  The in-app agent's caller is `"in-app"`, whichever backend runs. `uiIndependence.test.ts` fails if `renderer/`, `builtin-extensions/` or `common/` import an agent backend or its SDK.
- **One seam: `AgentHarness`**, built from `agent.backend` by `harness/backends.ts`. `AgentHost`, `Transcript` and the tools Rio registers are shared.
- **Every backend gets the same tools.** These are the command gateway (list, run, propose; ADR 0030) plus whatever the pool registers, and approval stays in the router.
  - pi takes them in-process.
  - Claude Code takes them as an in-process SDK MCP server.
  - Codex takes them from a private MCP endpoint (`McpEndpoint` with its own server factory and no connection file), with the token passed only in Codex's environment.

  The model sees Rio's names everywhere: Claude Code's `mcp__rio__` prefix is stripped.
- **Backends get Rio's tools and nothing of their own:**
  - Claude Code runs with `tools: []`, `settingSources: []`, `permissionMode: "dontAsk"` and an allow-list of Rio's tools. The user's CLAUDE.md, hooks and plugins stay out.
  - Codex runs read-only, with web search off and the user's own MCP servers from `~/.codex/config.toml` switched off. Its shell can't be removed, so the instructions say not to use it, and the sandbox means it can only read.
  - pi disables its default coding tools and uses the shared file tools (ADR 0032).
- **Who signs in where:**
  - Claude Code uses the local Claude Code login, or an Anthropic API key (`agent.claudeCode.apiKey`, a `$NAME`).
  - Codex uses its own login (`codex login`).
  - pi connects any of its providers from the model picker ("Connect a provider or log in…"), running pi's own login flow in Rio's dialogs. Its live catalogs refresh in the background, as in pi's picker. **Claude subscription OAuth is left out of pi's list:** a Claude subscription goes through the Claude Code backend, which is Anthropic's own product.
- **Sessions:**
  - Claude Code's sessions are filed under `<RIOCOMPOSER_HOME>/agent/claude-code`, apart from the user's own, and resumed with `resume`.
  - Codex threads are resumed by id. Rio keeps its own record of each Codex conversation in `<RIOCOMPOSER_HOME>/agent/codex`, because Codex's session files are not a documented format.

## Consequences
- Shipping Rio with Claude Code on a subscription to other people needs Anthropic's approval. Until then, the subscription is for the user's own copy, and API keys are the clearly allowed path.
- Claude Code runs one long-lived process per chat. Codex runs one `codex exec` per turn. Steering interrupts the turn and sends the new message next.
- Codex's model list is only its default plus the configured model: the SDK has no way to list models.

## Alternatives considered
- **OpenCode as the "any model" backend.** OpenCode 2 (Homebrew) has a new `/api` that the published SDK (1.x) does not match, and we could not load an MCP server into it. Pi already reaches OpenRouter and the other providers, so OpenCode was dropped.
- **Rio's MCP endpoint for every backend.** It is off by default, and its callers are outside agents whose cards show in the bottom-right panel. The in-app agent's cards belong in the chat.
- **Keeping pi only and using a Claude subscription through it.** This is the third-party use the Agent SDK terms rule out.
