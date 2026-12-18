# 0030. One command definition, one router in the main process, every surface an adapter

- Status: Accepted
- Date: 2026-12-18

## Context
"Everything is a command, and the agent can run every command" (CLAUDE.md) was true for the palette, but four surfaces each re-described commands in their own way:

- The palette, keybindings and buttons used `CommandRegistry`, which lived in the renderer. Commands existed only while a window was open.
- The in-app agent (pi) had a second registry of agent tools in main. It reached commands through gateway tools, plus tools that were not commands at all: `riocomposer_screenshot`, `riocomposer_propose`, and `rio_look` from the Rio host half.
- The `rio` CLI had its own `check`, `timeline` and `snapshot`.
- rio-dev (ADR 0029) reached commands through `window.__rio`.

Arguments were hand-written JSON Schema and never validated. Approval was enforced only by `runAsAgent` in the renderer, so a caller that did not go through it was not asked.

## Decision
- **A command is defined once,** with `defineCommand` from `@riocomposer/core` (`packages/core/src/commands/`): id, title, description, a **Zod** args schema, `approval: "agent"`, `describe(args)` and `execute(args, ctx)`. Zod gives the TypeScript types, the validation and the JSON Schema that agents see (`z.toJSONSchema`).
- **Commands run where their work is.** Host halves register data commands in main through `HostContext.commands` (`runs: "host"`): timeline edits, undo, check, export, snapshot, look, the workspace summary. These work without the workbench. The renderer keeps UI commands (`runs: "ui"`): layout, focus, playhead, selection, and anything that opens a dialog.
- **One `CommandRouter` in main** knows every command. It lists host commands itself and asks the renderer for UI ones. It validates arguments, and **enforces approval for agent callers in this one place**: it asks the renderer to show the card, and refuses when no window can show one. Then it dispatches the call to the host or to the renderer. Every call carries a **caller**: `person` (the palette, a key, a button), `agent` (pi, an MCP client) or `code` (one command calling another). Only `agent` callers are asked for approval, and only at the call that comes in from outside, not for the commands it calls in turn.
- **A command does not care where another runs.** `ctx.commands.execute(id)` goes through the router, so a host command can read the playhead from the UI command `rio.editorState`.
- **Results can be pictures.** A command returns plain JSON, or `content(text(…), image(…))` for parts the agent sees. `riocomposer_screenshot` becomes the command `workbench.screenshot`, and `rio_look` becomes `rio.look`. `HostContext.agent.registerTool` is removed: the agent's only tools are the router's gateway (list, run, propose).
- **The renderer's `CommandRegistry` holds UI commands plus a mirror of host commands,** so the palette, keybindings and widget actions show them all. A person runs a host command through `commands.run` with a `person` caller. Agents never go through the renderer's registry.
- **The card shows where the person will see it.** Each approval request records which agent asked. The in-app agent's cards stay above its chat input. Every other agent's (MCP, rio-dev) appear in a panel in the bottom-right corner, saying who asked, so they show with no chat open and no model set up. Sending a chat message cancels only the in-app agent's cards. The card itself is `ApprovalCard` in `@riocomposer/ui`.
- **Rio serves MCP** (`mcp.enabled` in settings, off by default). It is a Streamable HTTP endpoint on 127.0.0.1. Its address and a random token go into `<RIOCOMPOSER_HOME>/mcp.json`, readable only by the owner. Requests without the token, with a browser `Origin`, or with a `Host` other than 127.0.0.1 or localhost (DNS rebinding) are refused. The endpoint is stateless: each request gets a fresh MCP server, and an agent's call can wait on a card as long as the person takes. Every MCP caller is an `agent`. The tools are the same gateway the in-app agent has. `rio mcp` is a stdio bridge that reads the file, so an MCP client such as Claude Code never handles the token. It reads the file again after a failure, so it can start before Rio and survives a restart of it. Running two Rio apps with MCP on, the last one opened owns `mcp.json`.

## Alternatives considered
- **One MCP or agent tool per command.** Typed tools per command are attractive, but about 100 tools would fill a model's context. The gateway lists commands on demand, and its descriptions carry the same schemas.
- **The `@riocomposer/core` schema builder for args.** It describes forms: strings, numbers, objects. It has no enums, unions, nullables or numeric bounds, which commands use. Zod is already the schema language of the timeline and the engine.
- **Validating with a JSON Schema validator and keeping the schemas.** No types come from them, so every `execute` would restate its argument types by hand.
- **Keeping the router in the renderer.** Commands would stay tied to a window, and the approval rule would stay a renderer convention that any other path can skip.
- **Running the CLI through the router now.** Host halves need a `HostContext` (storage, render, the file watcher) that the plain-Node CLI does not build yet. `rio check` and `rio timeline` stay as they are, and running host commands headless is next (see the roadmap).

## Consequences
- Adding a capability is one `defineCommand`. It appears in the palette, keybindings, the in-app agent, every MCP client and rio-dev, with types, validation and approval enforced.
- The rule "the agent never changes data without a yes" is enforced in main, for every agent.
- Command results cross a process boundary: they must be JSON or content parts.
- A host command that needs UI state (the playhead) asks for it through a UI command, and fails with a clear message when there is no window.
- A new way into the app (MCP). It is off by default, bound to 127.0.0.1, and protected by a token in a file only the owner can read and by an `Origin` check.
