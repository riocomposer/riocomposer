# 0011. Workspace modules are bundled with esbuild and gated by trust

- Status: Accepted
- Date: 2026-12-15

## Context
Modules are TypeScript files the user or agent writes in the workspace, and they run inside Rio.

## Decision
The host bundles module files with esbuild, reloads them on save, and loads them into the renderer. Opening a workspace that contains code asks for **workspace trust** (as VS Code does); untrusted workspaces show the project but run no module code. Modules must be deterministic: output depends only on (params, t, assets, seed); a seeded RNG is supplied; no clock or network.

## Alternatives considered
- Plain JS without bundling: no TypeScript, no imports between modules.
- Running modules in a sandboxed worker: better isolation, but canvas and WebGL access are harder; revisit if needed.

## Consequences
A module error shows on its clips and in the problems list, not as a crash.
