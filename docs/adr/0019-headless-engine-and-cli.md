# 0019. A headless engine and CLI, so any agent can work on Rio projects

- Status: Accepted
- Date: 2026-12-16

## Context
HyperFrames grows through its CLI and agent skills: any Claude Code or Codex session can make videos with `npx hyperframes`, without the app. Its agent also checks its own work (renders a still, looks at it, runs checks).

## Decision
- The engine (load a project, `evaluate`, compositor, export) runs without the editor UI.
- A `rio` CLI exposes it: `rio render`, `rio snapshot --at`, `rio check` (validate files, anchors, modules), `rio timeline` (print the project as text).
- Rio's in-app agent gets the same abilities as tools: render frame t and look at it, validate, compare before and after.
- Workspace skills teach outside agents how to make Rio videos with the CLI.

## Alternatives considered
- Editor-only (the HyperFrames desktop app's model): agents outside the app can't help.

## Consequences
The engine must not depend on the workbench. `rio check` and `rio timeline` arrive with M1, `render` and `snapshot` with the compositor in M2.
