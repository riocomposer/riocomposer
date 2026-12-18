# 0029. Claude Code drives the running app like a person, through the debugging port

- Status: Proposed
- Date: 2026-12-18

## Context
Rio is built by Claude Code. Rio's own in-app agent could run commands and take screenshots (`riocomposer_*` tools), but Claude Code, which builds the features, could not reach the running app at all. It checked its work with typecheck, unit tests, `rio check` and `rio snapshot`: the video, never the workbench a person uses. Clicks, drags, keyboard shortcuts, focus, approval cards and what the screen shows went untested until the user tried them.

## Decision
- **`RIOCOMPOSER_CDP_PORT=<port>` opens Chromium's debugging port** on 127.0.0.1 (`main/automation.ts`). Without it, nothing changes.
- **`@riocomposer/testing`** (`packages/testing`) connects to it with `playwright-core` and drives the workbench page as a person does: the accessibility tree with refs (`ariaSnapshot({ mode: "ai" })`), real mouse and keyboard events (so pointer-event drags and hit-testing run for real, as they do inside Monaco and iframes), and screenshots of the window, a part, a widget or an element. Elements are named by role and accessible name, text or label, narrowed to a part, a widget or another element, never by CSS when that can be avoided.
- **`window.__rio`** (`renderer/automation.ts`) adds what a person cannot see: the command list, running a command (as a person, or `asAgent` with approval cards), the bounds of a part or widget, and `whenIdle()`.
- **The screen says when it has settled.** An `ActivityTracker` counts host calls in flight, frames being drawn, modules loading, playback and a working agent (not one waiting on an approval card), and `whenIdle()` resolves after a quiet moment and two frames. Built-ins report their own work through `UiContext.activity`. Every action waits on it instead of sleeping, and the in-app agent's `riocomposer_screenshot` does too.
- **`RIOCOMPOSER_TEST=1`** makes runs repeatable: a fixed 1440×900 window and no CSS animations or transitions. Each launch gets a fresh `RIOCOMPOSER_HOME` and a copy of the workspace, because opening a workspace writes into it.
- **A fake model** (`startFakeModel`) is a local Anthropic-compatible endpoint with scripted replies, set as `agent.endpoint`, so the agent's whole path (pi, tool calls, approval cards, results) runs with no real model.
- **The rio-dev MCP server** (`packages/testing/bin/rio-dev-mcp.js`, in `.mcp.json`) gives Claude Code these as tools: `rio_launch`, `rio_snapshot`, `rio_click`, `rio_drag`, `rio_press`, `rio_screenshot`, `rio_run`, `rio_wait_idle`, `rio_logs`, `rio_model`, `rio_run_scenario`… Each action settles and reports new console errors.
- **Scenarios replay a session.** A demo project's `scenario.json` is a list of steps with the same verbs as the tools, plus expectations (on the screen, a command's result, a project file, what the model was sent, no errors). `npm run e2e` in `apps/riocomposer` runs the code-level tests in `e2e/` and every demo's scenario.

## Alternatives considered
- **Playwright's `_electron.launch`.** It owns the process and needs its own launcher flags; the debugging port also lets Claude attach to an app the user already has open (`rio_attach`), and works the same with `electron-vite dev`.
- **The official Playwright MCP with `--cdp-endpoint`.** It would click and snapshot, but knows nothing of Rio: no command bus, no idle signal, no scratch home, workspace copy or fake model, and no scenarios. Its generic tools would also offer navigation and tabs that mean nothing here.
- **Commands only (what the in-app agent has).** They test the model and the host, not the UI wiring: a drag that calls the wrong command or a button that never renders passes.
- **Pixel coordinates from screenshots.** They break with every layout change; roles and names survive them, and naming every control is accessibility work Rio owes anyway.
- **Freezing the clock.** Playback and the editor run on frames, not wall time, and nothing on screen shows the time of day, so it was left out.

## Consequences
- A feature is checked the way the user will use it, before the user sees it; the first run already found that ⌘Z does not undo timeline changes (there is no binding).
- The accessibility tree is now an interface: a control without a role and a name is hard to test, and labels changed carelessly break scenarios. Clips, tracks, keyframes, tabs and form fields got names for this.
- With the port open, any local process can drive the app, so it is opt-in and bound to 127.0.0.1. `window.__rio` is always installed: reaching it needs that port or the developer tools, which can do more anyway.
- End-to-end runs need a display and take seconds per app launch; they stay out of `npm run test`.
