# 0026. Rendering runs in hidden windows of the app, for the CLI, export and the agent

- Status: Accepted
- Date: 2026-12-16

## Context
ADR 0008 says preview and export use the same compositor; ADR 0019 gives the agent eyes. The M2 design said `rio.export` would start a child process, so the editor stays responsive. The compositor needs Chromium (WebGL2, canvas, WebCodecs), so drawing cannot happen in Node.

## Decision
- One **render page** (`renderer/render.html`) loads a project, draws every frame with `@riocomposer/compositor`, and either encodes an MP4 (WebCodecs + Mediabunny, written in pieces through IPC with `fastStart: "reserve"`) or returns PNGs.
- `RenderService` in the main process runs each job in its own **hidden window** on that page. A video is written to `<path>.part` and renamed when complete, so a failed or cancelled export leaves nothing behind.
- Host halves get it as `HostContext.render(request, options)`; the Rio host half uses it for `rio.exportVideo`, `rio.snapshot` and the agent tool `rio_look`.
- `rio render` and `rio snapshot` start the app's Electron with `--rio-cli=…`: the same `runCli` as the headless commands, with a renderer passed in, and no workbench.
- The job is built from what the editor has (`renderProjectOf`): the timeline the editor holds, the script's marker times and cues, and the bundled module code.

## Alternatives considered
- A child process for exports (the M2 design): a hidden window already is a separate renderer process, so the editor stays responsive without a second Electron.
- Exporting from the viewport: the CLI and the agent would need the editor open, and the viewport would freeze while it exports.

## Consequences
Preview, export, CLI and the agent's eyes draw the same pixels. Each job pays for a window and a page load (about a second). Renders go to `<project>/renders/`, which new workspaces leave out of git.
