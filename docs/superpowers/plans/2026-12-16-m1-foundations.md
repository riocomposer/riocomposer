# M1 Foundations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rio workspaces and projects as versioned text files, a pure timeline model (validate, resolve, evaluate, undoable ops), a Node engine with module bundling, the `rio` CLI, and the app opening workspaces with agent-callable commands.

**Architecture:** `packages/timeline` is pure TypeScript (Zod 4, no DOM/Node). `packages/engine` adds disk access and esbuild module loading. The CLI (`apps/riocomposer/src/cli`) and the new `rio` built-in (host half + UI half) both call the engine.

**Tech Stack:** TypeScript, Zod 4 (`z.toJSONSchema`), esbuild 0.27, Vitest, tsup, electron-vite.

**Spec:** `docs/superpowers/specs/2026-12-16-m1-foundations-design.md`

## Global Constraints

- Code style from CLAUDE.md: `type` not `interface`; no barrel files except package entry points; explicit named exports; no comments unless the why is non-obvious.
- After every task: `npm run typecheck`, `npm run lint:fix`, `npm run build`, `npm run test`.
- `packages/timeline` imports nothing from Node, DOM, Electron or the app.
- Every file kind carries `"format": 1`; an unresolvable anchor never evaluates to time 0.
- Write commands carry `approval: "agent"` and `describe(args)`; reads are `hidden: true`.

## Review Focus

- A script edited so a marker's word disappears → "lost its word" warning, previous time kept if given, never 0. (Task 3 test.)
- Anchor cycles (`a.start = b.end`, `b.start = a.end`) → error diagnostic, no infinite loop. (Task 4 test.)
- A file with `"format": 2` → "made by a newer Rio" error; the host refuses to write it. (Tasks 2, 8 tests.)
- Invalid JSON written by the agent while the app is open → the last good doc stays, the problem is reported. (Task 8 test.)
- A module file with a syntax error → one diagnostic naming the file, the other modules still load. (Task 6 test.)

---

### Task 1: `@riocomposer/timeline` package skeleton + schemas

**Files:** Create `packages/timeline/{package.json,tsconfig.json,tsup.config.ts}`, `src/index.ts`, `src/schema.ts`, `src/schema.test.ts`.

**Produces:** `TimeSchema`, `ParamValueSchema`, `ClipSchema`, `TrackSchema`, `TimelineSchema`, `ProjectSchema`, `WorkspaceSchema` (Zod) and types `Time`, `Anchor`, `ParamValue`, `Keyframe`, `Clip`, `Track`, `Timeline`, `ProjectFile`, `WorkspaceFile`; `jsonSchemas(): Record<"workspace"|"project"|"timeline", object>`.

- [ ] Tests: the spec's Brazil timeline parses; `start: { at: "marker:x" }` parses; `at: "nonsense"` fails with a path; `$schema` key allowed; `jsonSchemas().timeline` has `properties.tracks`.
- [ ] Implement; build; commit.

### Task 2: Diagnostics and format upgrades

**Files:** `src/diagnostics.ts`, `src/format.ts`, `src/format.test.ts`.

**Produces:** `type Diagnostic = { severity: "error"|"warning"|"info"; file?: string; path?: string; message: string }`; `parseFile(kind, json, file) → { value?, diagnostics, newer: boolean }` (upgrades, then validates).

- [ ] Tests: format 1 passes; missing format → error; format 2 → error containing "newer Rio" and `newer: true`; Zod issue path rendered as `tracks[0].clips[1].start`.

### Task 3: Script markers and alignment

**Files:** `src/script.ts`, `src/script.test.ts`.

**Produces:** `parseScript(md) → { words: ScriptWord[]; markers: { id; wordIndex }[]; diagnostics }`; `resolveScriptMarkers(script, timed: {text,start,end}[] | undefined, previous?: Record<string,number>) → { times: Record<string,number>; diagnostics }`.

- [ ] Tests: `Brazil{#brazil}.` marks "Brazil"; markdown syntax (`#`, `*`) not words; duplicate id → error; alignment tolerates a transcription error two words before; deleted word → warning "lost its word" + previous time kept; no timed words → info "not voiced yet".
- [ ] Alignment: LCS over normalized tokens (lowercase, letters/digits only).

### Task 4: Time resolution and evaluation

**Files:** `src/resolve.ts`, `src/evaluate.ts`, `src/interpolate.ts`, tests.

**Produces:** `resolveTimeline(timeline, externalMarkers) → { clips: Map<id,{start,end}|undefined>; markers: Record<string,number>; diagnostics }`; `evaluate(timeline, t, ctx: { fps; markers?: Record<string,number> }) → { time; frame; layers: Layer[]; diagnostics }` with `Layer = { clipId; trackId; trackIndex; module; localTime; progress; params: Record<string,unknown> }`.

- [ ] Tests: clip anchored to `clip:a.end` + 0.5; cycle → error, both clips unplaced; unknown marker → error, clip unplaced; keyframe at marker − 0.4 resolves to clip-local time; `inOut` midpoint is 0.5; colours interpolate; strings step; `bind: "clip.progress"`; t snapped to frame; track order = layer order.

### Task 5: Operations and history

**Files:** `src/ops.ts`, `src/history.ts`, tests.

**Produces:** `type TimelineOp` (addTrack, removeTrack, insertClip, updateClip, removeClip, setParam, setMarker, removeMarker, replace); `applyOp(timeline, op) → { timeline; inverse }`; `class History { push(inverse, label); undo(apply); redo(apply) }`.

- [ ] Tests: each op followed by its inverse round-trips to deep-equal; duplicate clip id throws a readable message; `History` undo then redo.

### Task 6: `@riocomposer/engine` (Node)

**Files:** `packages/engine/…`, `src/workspace.ts`, `src/modules.ts`, `src/check.ts`, `src/scaffold.ts`, `src/print.ts`, `src/builtinModules.ts`, tests with temp dirs.

**Produces:** `findWorkspaceRoot(dir)`, `loadWorkspace(root, { runModules })`, `loadProject(ws, name)`, `checkWorkspace`, `checkProject`, `createWorkspace(dir, name)`, `createProject(ws, name)`, `formatTimeline(project, at?)`, `loadModules(dirs) → { modules: Map<id, ModuleInfo>; diagnostics }`.

- [ ] Tests: create workspace + project → check is clean; moving-square benchmark expressed as a timeline evaluates; module with syntax error → one diagnostic; project module shadows workspace module; unknown param fails the module's schema.

### Task 7: `rio` CLI

**Files:** `apps/riocomposer/src/cli/rio.ts`, `bin/rio.js`, electron-vite input, `package.json` bin + esbuild dependency.

- [ ] Verify: `rio new workspace /tmp/x && rio new project demo --workspace /tmp/x && rio check /tmp/x` exits 0; `rio timeline demo --at 1` prints layers; a broken file exits 1.

### Task 8: `rio` built-in (host half, UI half, commands)

**Files:** `builtin-extensions/rio/{host.ts,ui.tsx,WorkspaceWidget.tsx,TimelineWidget.tsx,commands.ts}`, `builtin-extensions/host.ts`, `manifest.ts`, `Session.ts` wiring, `main/index.ts` argv.

- [ ] Host: current workspace, trust, watcher, per-project `History`, ops applied to files; refuses writes to newer-format files; invalid JSON keeps last good doc.
- [ ] UI: Rio view, two widgets, commands from the spec with args schemas.
- [ ] Verify in the running app: open a scratch workspace, run `timeline.insertClip` via the palette, see it in the file and undo it.

### Task 9: Docs

- [ ] ADR index/roadmap: M1 status; a benchmark note if the format expresses B1; CLAUDE.md mentions `packages/timeline`, `packages/engine` and the `rio` CLI.
