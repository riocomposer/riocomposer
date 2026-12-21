# AGENTS.md

This file guides coding agents (Claude Code, Codex and others) working in this repository. `CLAUDE.md` imports it.

**Where Rio is going:** Riocomposer is becoming Rio, an AI video editor. `docs/ROADMAP.md` says what milestone we are on and what's next; update it as milestones move. Read `docs/adr/` (architecture decisions, indexed in its README) before changing the architecture, and add an ADR when you decide something a future reader would question. Every milestone ends with a HyperFrames comparison in `docs/benchmarks/`. **Every feature gets a demo project** in the examples repository, `../riocomposer-examples` (a Rio workspace; its `README.md` lists the demos): when a feature lands, add or update `projects/<feature>/` there with a `README.md` saying what to look at, then run `rio check` and `rio snapshot` in it. A feature is not done until its demo is. **Use the feature before you say it works** (ADR 0029, the `rio-dev` skill): the rio-dev MCP server launches the app on a copy of a demo and lets you click, drag, type and look as the user would. Write what you did into the demo's `scenario.json` and run `npm run e2e` in `apps/riocomposer`. The full design is `docs/superpowers/specs/2026-12-15-rio-architecture-design.md`.

## What this repo is

**Riocomposer is a desktop workbench with an AI agent beside it.** `riocomposer` (`apps/riocomposer`) is an Electron app, configured by `~/.riocomposer` (`settings.json`, `layout.json`; `RIOCOMPOSER_HOME=<dir>` points it at a scratch home). It is published to npm as `riocomposer`; `bin/riocomposer.js` launches the bundled Electron against the package, so `npm i -g riocomposer && riocomposer` works.

- **The window is laid out like VS Code** (ADR 0025): four parts, `left` (the side bar), `center`, `bottom` (the panel) and `right` (the agent's chats and side widgets), each holding tabs that show one widget each. The left bar's icons are the left part's tabs; clicking the active one hides the side bar; the gear opens Settings as a center tab. A widget declares `defaultPart`/`order` and is placed there once; the user can open (⌘T, `layout.addWidget`), close (⌘W), drag tabs between parts (`layout.moveTab`), resize, hide (⌘B, ⌥⌘J, ⌘J) and maximize parts. A widget's `actions` show in its part's header. The model is pure functions in `renderer/workbench/layout/layoutModel.ts`; `LayoutService` owns the state; `PartView`/`ActivityBar`/`tabDrag` are the UI. Dragging uses pointer events and hit-testing, not HTML5 drag and drop, because Monaco and iframes swallow native drag events.
- **Settings are a Monaco JSON editor** (`builtin-extensions/settings/`). `settingsSchema.ts` builds the JSON Schema from what is installed right now (themes, commands, widgets, models), so every key autocompletes and validates; Monaco itself is set up in `settings/monaco/`. A setting the app writes must be allowed by the schema (a test checks the defaults).
- **The agent is pi** ([pi.dev](https://pi.dev), `PiHarness`). Each chat is a tab (in the right part by default, ⌘J), its own conversation (its own `AgentHost` in the host's `AgentPool`, addressed by chat id), so several run in parallel; ⇧⌘J opens a new one. `settings.views.overrides.<widgetId>` renames a widget or gives it agent instructions. Models come from pi's own providers, plus the optional Anthropic-compatible `agent.endpoint` in settings (its token is a `$ENV_NAME` reference, never a value).
- **Everything is a command, defined once, run through one router** (ADR 0030; read it before touching commands). A command is `defineCommand` from `@riocomposer/core`: a `description`, **Zod** `args` (validated on every call, and turned into the JSON Schema agents see), `hidden: true` for read-only ones that would only clutter the palette. It runs where its work is: data commands in a host half (`ctx.commands.register` in `HostContext`, e.g. `builtin-extensions/rio/hostCommands.ts`), screen commands in the UI half (`UiContext.commands`, e.g. `rio/commands.ts`, shell ones in `renderer/workbench/workbenchCommands.ts`). The `CommandRouter` in main (`Session.commands`) knows them all; the renderer's registry mirrors the host's for the palette and keys. Any command can call any other with `ctx.commands.execute`, wherever it runs. A result is JSON, or `content(text(…), image(…))` for pictures an agent sees (`workbench.screenshot`, `rio.look`). Every agent has the list, run and propose tools (`main/services/commands/gateway.ts`). The in-app harnesses also expose workspace file tools backed by Rio host commands (ADR 0032). Reads return compact summaries; actions do exactly what the button does. A feature is not finished until an agent can drive it.
- **An agent never changes the user's data without a yes, enforced in main.** A command that writes is marked `approval: "agent"` with a `describe(args)`. Every call carries a caller (person, agent, code); the router asks before an agent's call runs, with a card: above the chat input for the in-app agent, in a bottom-right panel for any other. A person using the same command from a button or the palette is not asked.
- **Rio serves MCP** when `mcp.enabled` is set: on 127.0.0.1, with a token in the owner-only `<RIOCOMPOSER_HOME>/mcp.json` (`main/services/mcp/McpEndpoint.ts`). `rio mcp` is the stdio bridge an MCP client such as Claude Code runs.
- **Prompts live in one catalog.** `PromptManager` (`main/services/prompts/`) owns every prompt; the built-in ones are in `catalog.ts`, with `{{variables}}` where data goes. Code asks for a prompt by id and only supplies data. `settings.views.overrides.<id>.agentPrompt` is the other source. All are listed read-only in the Prompts widget.
- **Widgets have actions.** `WidgetDefinition.actions` is a list of `{ command, title, icon }` shown in the part's header while the widget's tab is active. A button only runs a command. The status bar takes items at its left and right ends (`ctx.statusBar.register`).

**Rio's model lives in two packages.** `packages/timeline` (`@riocomposer/timeline`) is pure TypeScript with no Node or DOM: the file schemas and format versions, script markers and word alignment, time resolution, `evaluate(timeline, t)`, and undoable `applyOp`/`History`. `packages/engine` (`@riocomposer/engine`, Node) loads workspaces and projects from disk, bundles workspace modules with esbuild, checks projects and scaffolds new ones. The `rio` command (`apps/riocomposer/bin/rio.js`, `src/cli/rio.ts`) opens the app (`rio <folder>`) or runs `rio new`, `rio check`, `rio timeline` headless, and `rio mcp` bridges MCP clients to the open app; `rio render` and `rio snapshot` run in the app's Electron without the workbench. Every render (CLI, `rio.exportVideo`, `rio.look`) is a hidden window on `renderer/render.html`, run by the main process's `RenderService` and offered to host halves as `HostContext.render` (ADR 0026). The `rio` built-in (`builtin-extensions/rio/`) is the app side: its host half owns the open workspace, the file watcher, undo and the data commands (`timeline.*` edits, check, export, `rio.look`); its UI half is the Rio widgets (workspace, viewport, timeline, inspector), the commands that need the screen (playhead, playback, selection, dialogs) and its status items. A project's other `timelines/*.rio.json` are compositions (ADR 0033): placed as one clip by `"module": "<id>"`, evaluated into the clip's `children` and drawn into its texture, held at their `"beat": true` markers until the placing clip's `beats` say; the host keeps one undo history per composition and edits the one open in the editor. HTML clips (ADR 0028) are `.html` modules drawn by `HtmlHost` (`packages/compositor`) in a host page the file protocol serves at `/__rio/html-host.html`; read the ADR before touching how that iframe is styled or when its pages are removed, as Chromium throttles or crashes otherwise. The timeline lays everything out in timeline coordinates once and lets the browser scroll it: what stays in view while scrolling (the names column, the ruler, clip names) is CSS `position: sticky`, never a position computed from the scroll offset in React, which lags a frame and wobbles (clips are `overflow: clip`, not `hidden`, so their names can stick).

The foundations live in `packages/ui` (`@riocomposer/ui`: theming, commands, keybindings, components including `DataGrid`, `SchemaForm` and `Markdown`), `packages/core` (`@riocomposer/core`: the Zod-based `schema` builder) and `packages/sdk` (`@riocomposer/sdk`: the contract between the built-ins and the shell).

## Testing in the running app

`@riocomposer/testing` (`packages/testing`) drives the real app through Chromium's debugging port (`RIOCOMPOSER_CDP_PORT`; `RIOCOMPOSER_TEST=1` fixes the window and stops animations). It uses the accessibility tree, real mouse and keyboard events, `window.__rio` (commands and `whenIdle()`, `renderer/automation.ts`) and a scripted fake model for the agent. Coding agents reach it through the rio-dev MCP server (`packages/testing/bin/rio-dev-mcp.js`, registered for Claude Code in `.mcp.json`). The tests are `apps/riocomposer/e2e/*.e2e.ts` plus every demo's `scenario.json`. So that this keeps working:

- **Every control has a role and an accessible name** that a person would use ("title", "Edit saturation", "Track html"). Name new controls; never make a test reach for CSS or coordinates.
- **Async work the screen waits on reports itself** through `ctx.activity.track(label, promise)` (or `begin` for ongoing work like playback). Host calls are counted already. Otherwise screenshots and tests look too early.

## Git

**Work on `main` and commit there. Do not create branches** (or worktrees) unless the user asks for one. The same goes for `../riocomposer-examples`. Pushing is still only when the user asks.

## Daily commands

- `npm run typecheck` — TypeScript across all packages.
- `npm run lint:fix` — Biome with auto-fix.
- `npm run build` — Turbo build.
- `npm run test` — Vitest. Test files use `.test.ts`.
- `npm run dev` — run the Electron app in dev mode (`RIOCOMPOSER_CDP_PORT=9222 npm run dev -w riocomposer` lets the rio-dev tools attach; the root script goes through Turbo, which drops the variable).
- `npm run e2e -w riocomposer` — the end-to-end tests and the demos' scenarios, against the built app (build first).

**After every change, run `typecheck`, `lint:fix`, AND `build`.** Build catches things that typecheck does not — package re-export drift and renderer bundling. The app typechecks against the packages' `dist`, so rebuild them after changing a package.

## Project layout

Turborepo monorepo (npm workspaces).

- `apps/riocomposer` — Electron + electron-vite.
  - `src/common/host-contract.ts` — the only channel between UI and host. Add capabilities here first; the renderer never imports `src/main`.
  - `src/main` — host services: `Session` (the renderer view, host server, agent and the built-ins' host halves), `AgentHost`/`AgentPool` (pi SDK), `ExtensionHost`, `LocalFileSystem`, settings/storage/secrets, `PromptManager`, the `riocomposer_*` agent tools.
  - `src/renderer` — the workbench: `WidgetRegistry`, `LayoutService`, the left bar (`ActivityBar`), the parts (`PartView`), chat tabs kept in step with `AgentChatsState` by `Workbench`, the status bar and overlays.
  - `src/builtin-extensions` — rio, chat (the chat tabs' widget), prompts, settings; each registers its widgets, status items and commands at startup, using only `@riocomposer/sdk`, `@riocomposer/ui` and `@riocomposer/core`. A new feature is usually a new built-in: add it to `manifest.ts` and `ui.ts`.
- `packages/ui`, `packages/core`, `packages/sdk` — see above. Internal: nothing outside this repo codes against them.
- `packages/testing` — drives the running app for coding agents (the rio-dev MCP server) and the end-to-end tests.

## Conventions

### The SDK is internal

`@riocomposer/sdk` is the contract between the built-ins and the shell (`UiContext`, `HostContext`). Built-in widgets must not use private hooks — if they need something, add it to `UiContext`/`HostContext`.

### Markdown

There is one renderer, `Markdown` in `@riocomposer/ui` (Markdoc underneath, with Mermaid diagrams); never add another. Extend it through its `fences`, `formats` and `tags` props. Markdoc only maps components for capitalised tag names, so node overrides are named `Md*`.

### Code style

- **Use `type`, not `interface`**, except where declaration merging is genuinely needed.
- **No barrel `index.ts` files.** Import from the file that defines the thing. Public package entry points (`packages/*/src/index.ts`) are the only exception.
- **Explicit named exports** — never `export *`.
- **Inline event handlers** for short handlers.
- **No comments** unless the WHY is non-obvious.

## Component conventions

- **Forms are `SchemaForm`, always.** If it cannot express a field, add a field renderer under `packages/ui/src/components/field-renderers/<name>/` and register it in `renderer-factory.tsx`.
- **Centralised `<ActivityIndicator>`** for loading states; `<Button isLoading>` for submitting buttons.
- **Buttons have one size and one look.** `Button` has no `variant`; `size="icon"` is the square icon button. A selected tab or toggle is shown with a `className` tint.
- **Groups of buttons are always a `ButtonBar`.** Toolbars of icon buttons and tab strips are not button bars.
- **Type definitions inline before the component**, e.g. `export type CardProps = ...` immediately above `Card`.

## Theming

Tailwind v4 + CSS variables. Components use the **status tokens** (`info`, `success`, `warning`, `highlight`) for anything that carries meaning, never the `chart-N` colours. The token mapping is in `packages/ui/src/theme.css`; themes live in `packages/ui/src/theming/themes/` and are registered through `ThemeRegistry`.
