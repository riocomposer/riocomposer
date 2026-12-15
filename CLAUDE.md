# CLAUDE.md

Turborepo monorepo (npm workspaces), TypeScript, Biome for formatting and linting.

## Layout

- `apps/riocomposer` — Electron desktop app (electron-vite, TypeScript). `src/main` is the main process, `src/preload` exposes `window.riocomposer` via `contextBridge`, `src/renderer` is the Vite-built UI. Builds to `out/`. Published to npm as `riocomposer`; `bin/riocomposer.js` launches the bundled Electron against the package, so `npm i -g riocomposer && riocomposer` works.
- `packages/` — shared workspace packages (none yet).

## Commands

- `npm run build` — Turbo build.
- `npm run typecheck` — TypeScript across all workspaces.
- `npm run lint:fix` — Biome with auto-fix.
- `npm run dev` — run the Electron app in dev mode.
