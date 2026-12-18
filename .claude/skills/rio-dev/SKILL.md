---
name: rio-dev
description: Use to see a Riocomposer change working in the real app — clicking, dragging, typing and looking as the user would — and to write the demo's scenario.json and the e2e tests. Use after any change to the workbench, a widget, a command, the agent's path or what the viewport draws, before saying it works.
---

# Testing Rio by using it

The rio-dev MCP server (`.mcp.json`, ADR 0029) drives the running app like a person: real mouse and keyboard, the accessibility tree, screenshots. Unit tests check the model. This checks what the user will do.

## The loop

1. **Build what the tools run.** `npm run build` at the root (or `npx electron-vite build` in `apps/riocomposer` after app-only changes). If `packages/testing` changed, rebuild it and run `/mcp` to restart the server. Or pass `dev: true` to `rio_launch` for electron-vite's watch mode: renderer edits hot reload, and the tools reconnect when main edits restart the app.
2. **`rio_launch { project: "<demo>" }`.** This opens a copy of `../riocomposer-examples` with only that project, in a fresh home and test mode. Add `trust: true` for workspace modules and scripted HTML pages, and `fakeModel: [...]` to drive the agent.
3. **Look.** `rio_snapshot { in: { widget: "rio.timeline" } }` returns roles, names and `[ref=eN]`. `rio_screenshot` shows the screen. Narrow both with `in` to keep them short.
4. **Act like a person.** `rio_click`, `rio_drag { from, by: { x: 80, y: 0 } }`, `rio_press { key: "Meta+B" }`, `rio_fill`, `rio_type`, `rio_scroll`. Name elements as a person would: `{ "role": "button", "name": "title", "in": { "widget": "rio.timeline" } }`, or `{ "ref": "e42" }` from the last snapshot. Each action waits for the screen to settle and reports new console errors.
5. **Check.** Look again, read files, or read state with `rio_run` (`rio.editorState`, `rio.timeline`, `workbench.getState`). Use commands to set up and read, and clicks to test.
6. **Write it down.** Turn the session into the demo's `projects/<demo>/scenario.json` (same verbs, plus `expect`), run it with `rio_run_scenario`, and run `npm run e2e` in `apps/riocomposer`.

## Names on screen

- Parts: `left`, `center`, `bottom`, `right`. Widgets: `rio.workspace`, `rio.viewport`, `rio.timeline`, `rio.inspector`, `riocomposer.settings`, `riocomposer.chat`.
- Timeline: `group "Track <name>"` → `button "<clip id>"` (`[pressed]` when selected) whose right edge is `{ "title": "Drag to change the length of <clip>" }`. Keyframe rows: `group "<param> keyframes"` → `button "<param> keyframe of <clip> at <t>s"`.
- Inspector: `button "Edit <field>"`, then the input inside `group "<field>"` (a `spinbutton` for numbers). Enter applies.
- Part header actions (Undo, Add Marker…) are in the part, not the widget: `in: { part: "bottom" }`.
- If a control has no name, give it one (`aria-label`) rather than reaching for CSS or coordinates.

## Scenario steps

`{ "do": "click" | "hover" | "fill" | "type" | "press" | "drag" | "scroll" | "run" | "idle" | "wait" | "screenshot", ... }` and `{ "expect": "visible" | "hidden" | "text" | "command" | "file" | "model" | "noErrors", ... }`. Checks are `equals`, `notEquals`, `contains` and `notContains`. A `path` such as `[id=note].start` finds the object with that id anywhere in the file. Top level: `title`, `trust`, `model` (fake model turns), `steps`. See `packages/testing/src/scenario.ts`.

## Things to know

- The agent counts as busy while it works, but not while an approval card waits for you. Click OK or Cancel. `rio_run` with `asAgent` goes through main's router as an agent (ADR 0030); its card appears in the "Agent requests" panel at the bottom right, not in the chat (`in: { role: "region", name: "Agent requests" }`).
- In an untrusted workspace, HTML clips are sandboxed, and Chromium logs "Blocked script execution". That is expected (ADR 0028).
- `rio_attach { port }` connects to an app the user started with `RIOCOMPOSER_CDP_PORT=<port>`. That app uses their real files.
- Screenshots and anything else worth keeping go to the scratchpad, not the repo.
