# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

**Where Rio is going:** Riocomposer is becoming Rio, an AI video editor. `docs/ROADMAP.md` says what milestone we are on and what's next; update it as milestones move. Read `docs/adr/` (architecture decisions, indexed in its README) before changing the architecture, and add an ADR when you decide something a future reader would question. Every milestone ends with a HyperFrames comparison in `docs/benchmarks/`. The full design is `docs/superpowers/specs/2026-12-15-rio-architecture-design.md`.

## What this repo is

**Riocomposer is a desktop workbench with an AI agent beside it.** `riocomposer` (`apps/riocomposer`) is an Electron app, configured by `~/.riocomposer` (`settings.json`, `layout.json`; `RIOCOMPOSER_HOME=<dir>` points it at a scratch home). It is published to npm as `riocomposer`; `bin/riocomposer.js` launches the bundled Electron against the package, so `npm i -g riocomposer && riocomposer` works.

- **The left bar lists views** (like VS Code's activity bar): Home, Prompts, and Settings pinned at the bottom. `settings.views` can rename, hide and reorder them and give one its own agent instructions.
- **Views are docks of widgets, and the arrangement is the user's.** A view starts from its `layout` template the first time it is shown; after that the user can add any registered widget (the + in the title bar, ⌘T, `layout.addWidget`), close blocks (⌘W), drag a block by its header to dock it beside another block, swap it (drop in the centre) or dock it along an edge of the whole view, resize splits, and maximize. Each view's tree is saved in `layout.json` and kept as is; `layout.resetView` puts a view back to its template. The model is pure functions in `renderer/workbench/layout/layoutModel.ts`; `LayoutService` owns the state; `Dock`/`Block`/`dockDrag` are the UI. Dragging uses pointer events and geometry hit-testing, not HTML5 drag and drop, because Monaco and iframes swallow native drag events.
- **Settings are a Monaco JSON editor** (`builtin-extensions/settings/`). `settingsSchema.ts` builds the JSON Schema from what is installed right now (themes, commands, views, models), so every key autocompletes and validates; Monaco itself is set up in `settings/monaco/`. A setting the app writes must be allowed by the schema (a test checks the defaults).
- **The agent is pi** ([pi.dev](https://pi.dev), `PiHarness`), shown in the panel beside every view (⌘J). The panel has chat tabs, each its own conversation (its own `AgentHost` in the host's `AgentPool`, addressed by chat id), so several run in parallel; ⇧⌘J opens a new one. Models come from pi's own providers, plus the optional Anthropic-compatible `agent.endpoint` in settings (its token is a `$ENV_NAME` reference, never a value).
- **Everything is a command, and the agent can run every command.** The agent's tools are `riocomposer_list_commands` (with each command's argument JSON Schema), `riocomposer_run_command`, `riocomposer_propose` and `riocomposer_screenshot`. Anything Riocomposer can do, on screen or not, must have a command (`ctx.commands.register`, with `description` and an `args` JSON Schema so a model can call it correctly, and `hidden: true` for read-only ones that would only clutter the palette). Reads return compact summaries; actions do exactly what the button does. A feature is not finished until the agent can drive it. Shell commands are in `renderer/workbench/workbenchCommands.ts`.
- **The agent never changes the user's data without a yes, enforced in code.** A command that writes is marked `approval: "agent"` with a `describe(args)`. When the agent runs it, `runAsAgent` (`renderer/workbench/agentCommands.ts`) parks it as a card with OK and Cancel above the chat input (`ApprovalService`); a person using the same command from a button or the palette is not asked.
- **Prompts live in one catalog.** `PromptManager` (`main/services/prompts/`) owns every prompt; the built-in ones are in `catalog.ts`, with `{{variables}}` where data goes. Code asks for a prompt by id and only supplies data. `settings.views.overrides.<id>.agentPrompt` is the other source. All are listed read-only in the Prompts view.
- **Views have a toolbar.** `ViewDefinition.toolbar` is a list of `{ command, title, icon }` shown in the title bar while the view is active. A button only runs a command.

**Rio's model lives in two packages.** `packages/timeline` (`@riocomposer/timeline`) is pure TypeScript with no Node or DOM: the file schemas and format versions, script markers and word alignment, time resolution, `evaluate(timeline, t)`, and undoable `applyOp`/`History`. `packages/engine` (`@riocomposer/engine`, Node) loads workspaces and projects from disk, bundles workspace modules with esbuild, checks projects and scaffolds new ones. The `rio` command (`apps/riocomposer/bin/rio.js`, `src/cli/rio.ts`) opens the app (`rio <folder>`) or runs `rio new`, `rio check`, `rio timeline` headless. The `rio` built-in (`builtin-extensions/rio/`) is the app side: its host half owns the open workspace, the file watcher and undo; its UI half is the Rio view and the `rio.*`/`timeline.*` commands.

The foundations live in `packages/ui` (`@riocomposer/ui`: theming, commands, keybindings, components including `DataGrid`, `SchemaForm` and `Markdown`), `packages/core` (`@riocomposer/core`: the Zod-based `schema` builder) and `packages/sdk` (`@riocomposer/sdk`: the contract between the built-ins and the shell).

## Daily commands

- `npm run typecheck` — TypeScript across all packages.
- `npm run lint:fix` — Biome with auto-fix.
- `npm run build` — Turbo build.
- `npm run test` — Vitest. Test files use `.test.ts`.
- `npm run dev` — run the Electron app in dev mode.

**After every change, run `typecheck`, `lint:fix`, AND `build`.** Build catches things that typecheck does not — package re-export drift and renderer bundling. The app typechecks against the packages' `dist`, so rebuild them after changing a package.

## Project layout

Turborepo monorepo (npm workspaces).

- `apps/riocomposer` — Electron + electron-vite.
  - `src/common/host-contract.ts` — the only channel between UI and host. Add capabilities here first; the renderer never imports `src/main`.
  - `src/main` — host services: `Session` (the renderer view, host server, agent and the built-ins' host halves), `AgentHost`/`AgentPool` (pi SDK), `ExtensionHost`, `LocalFileSystem`, settings/storage/secrets, `PromptManager`, the `riocomposer_*` agent tools.
  - `src/renderer` — the workbench: `ViewRegistry` (views resolved against `settings.views`), `WidgetRegistry`, `LayoutService`, the left bar (`Launcher`), the dock, the agent panel (`AgentPanel.tsx`, state in `AgentPanelState.ts`, deliberately outside any view's layout), the status bar and overlays.
  - `src/builtin-extensions` — home, chat (the agent panel's widget), prompts, settings; each registers its widgets, views and commands at startup, using only `@riocomposer/sdk`, `@riocomposer/ui` and `@riocomposer/core`. A new feature is usually a new built-in: add it to `manifest.ts` and `ui.ts`.
- `packages/ui`, `packages/core`, `packages/sdk` — see above. Internal: nothing outside this repo codes against them.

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
