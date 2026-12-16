# M1 Foundations — design

Date: 2026-12-16. Milestone: M1 in `docs/ROADMAP.md`. The user handed over the decisions for this milestone ("I trust your decisions. Don't ask."); everything below that is not quoted from them is my call, listed at the end for review.

## Intent

The ground every later milestone stands on, with no video editor yet. When M1 is done:

- `rio` is one command. `rio` (or `rio <folder>`) opens the Electron app; `rio check`, `rio timeline`, `rio new …` work headless in a terminal, for people, CI and outside agents (ADR 0019).
- A **workspace** is a folder holding **N projects plus a shared pool** of modules, assets and skills. The user's words: "1 workspace = N projects inside… if you have characters or shared components or shared assets… multiple projects shared a common pool". A user can have as many workspaces as they like.
- A project is text: a versioned JSON timeline (ADR 0020), a `script.md` whose markers live next to their words (ADR 0017), and modules written in TypeScript.
- Every edit is a typed, undoable operation that is also a command, so the agent can do anything a person can, with approval for writes (ADR 0005).
- Invalid files are caught with precise messages, never silently "fixed".

Reference case (from the user): the voice-over says "Brazil", and a world map focuses on Brazil at that word. Rewriting the line must keep them in sync.

## Goals / non-goals / anti-goals

- **Goals:** the file formats with schemas; a pure `@riocomposer/timeline` package (validate, resolve time, evaluate at t, operations with inverses, upgrade old formats); a Node engine that loads workspaces from disk and bundles modules; the `rio` CLI; the app opening a workspace, listing projects, showing a project's timeline and problems; timeline operations as agent-callable commands.
- **Non-goals (M1):** drawing anything (the compositor is M2); TTS and alignment providers (M3), though the alignment of script words to timed words is built and tested now because markers depend on it; nested timelines (M2); the visual timeline and inspector (M2).
- **Anti-goals:** a format only Rio's UI can write; markers that drift silently; an anchor that resolves to 0 when it cannot be resolved; workspace code running without the user's consent in the app.

## Approaches considered

1. **Pure model package + Node engine + thin app/CLI shells** (chosen). `packages/timeline` has no DOM or Node dependency, so the renderer (M2 compositor), the host and the CLI share one implementation. `packages/engine` adds disk and esbuild. The app and CLI only call the engine.
2. Put everything in the Electron host and have the CLI drive the app. Rejected: the CLI would need a display, and outside agents/CI could not use it (ADR 0019).
3. Write the model inside `apps/riocomposer`. Rejected: the renderer and CLI both need it, and the layout model already shows the pure-functions style working.

## Files on disk

```
my-workspace/
  rio.workspace.json            { "format": 1, "name": "…" }
  AGENTS.md                     how an agent makes Rio videos here (written by `rio new workspace`)
  modules/                      shared modules (*.ts), id = path without extension, e.g. "lower-third"
  assets/                       shared media
  skills/                       agent skills (markdown)
  .rio/schemas/*.json           JSON Schemas, so any editor autocompletes Rio files
  projects/<name>/
    project.rio.json            { "format": 1, "name", "width", "height", "fps", "timeline": "timelines/main.rio.json", "script": "script.md" }
    script.md                   narration; markers as Brazil{#brazil}
    narration/words.json        timed words (written by TTS/transcription in M3; hand-written for now)
    timelines/main.rio.json     the timeline
    modules/  assets/           project-local; a project module shadows a workspace one with the same id
```

## The timeline format (format 1)

```json
{
  "format": 1,
  "markers": [{ "id": "drop", "at": 4 }],
  "tracks": [
    { "id": "main", "clips": [
      { "id": "map", "module": "world-map", "start": 0, "duration": 20,
        "params": {
          "focus": { "keyframes": [
            { "t": 0, "value": "world" },
            { "t": { "at": "marker:brazil", "offset": -0.4 }, "value": "brazil", "ease": "inOut" }
          ] }
        } }
    ] }
  ]
}
```

- **Time** is seconds or an anchor `{ "at": "marker:<id>" | "clip:<id>.start" | "clip:<id>.end", "offset"?: s }`. A clip's `start` is a Time; `duration` is seconds.
- **Keyframe `t`** is clip-local seconds, or an anchor (absolute, converted to clip-local). The Brazil case is a keyframe anchored to a marker.
- **Param value** is a literal, `{ "keyframes": [...] }` or `{ "bind": "<source>", "map"?: {...} }` (ADR 0006). M1 evaluates `time`, `clip.time` and `clip.progress`; other sources (narration loudness, beats) arrive with M3 and report "not available yet".
- **Markers** come from two places: the timeline's `markers` (beats, cuts, plain times) and `script.md` tags. Ids are unique across both.
- Eases: `linear`, `in`, `out`, `inOut` (cubic), `hold`. Interpolated: numbers, arrays of numbers, `#rrggbb` colours; anything else steps.
- Track order is draw order: the first track is at the back.
- Times are seconds in the file and snapped to frames at evaluation (`frame = round(t × fps)`).

## Markers in the script (ADR 0017)

`script.md` is markdown. A tag `{#id}` right after a word marks that word. Parsing yields the plain words and which word each marker sits on. Given timed words (`narration/words.json`: `[{ "text", "start", "end" }]`), the words are aligned by normalized text using a longest-common-subsequence alignment (the timed words are what was spoken, so small differences such as punctuation, case and transcription errors around the marker must not break it). A marker gets its word's start time.

- Marker on a word that has no match: diagnostic "marker *x* lost its word"; if a previous time is known (passed in) it keeps that, otherwise it is unresolved.
- No `words.json` yet: script markers are "not voiced yet" (info).
- **An unresolved anchor is never 0.** A clip whose start cannot be resolved is left out of evaluation and reported; a keyframe whose time cannot be resolved is ignored and reported.

## Validation and diagnostics

One list of `{ severity: "error" | "warning" | "info", file, path, message }`. Errors: schema violations (with the JSON path), duplicate ids, references to unknown markers/clips, anchor cycles, unknown modules, params that fail their module's schema. Warnings: lost markers, overlapping clips on one track. `rio check` exits 1 on errors.

## Operations (ADR 0005)

`applyOp(timeline, op) → { timeline, inverse }`, pure, in the style of `layoutModel.ts`. Ops: `addTrack`, `removeTrack`, `insertClip`, `updateClip` (start, duration, track, module), `removeClip`, `setParam` (any value form, or remove), `setMarker`, `removeMarker`, and `replace` (a whole document; used to record external file edits). Each returns its inverse, so undo/redo is a stack of inverses (`History`). Invalid ops (unknown clip, duplicate id) throw with a message a model can act on.

In the app, ops are commands (`timeline.*`) with argument JSON Schemas, `approval: "agent"` and `describe(args)`. The host applies them to the file and writes it back. The agent may also edit the files directly; the file watcher validates the new content, records it as a `replace` in the history, and reports problems; invalid JSON keeps the last good document in memory.

## Modules (ADR 0011)

```ts
import { defineModule, z } from "rio";
export default defineModule({
  kind: "visual",
  title: "World map",
  params: z.object({ focus: z.enum(["world", "brazil"]).default("world") }),
});
```

- Kinds: `visual`, `transition`, `effect`, `audio`, `generator`. The drawing backend is added to the contract in M2; M1 needs only the metadata and the params schema.
- Built-ins: `rect`, `text`, `image` (enough to express the moving-square benchmark).
- The engine bundles each module file with esbuild (the `rio` import resolves to a shim providing `defineModule` and Zod), imports it and reads its params schema as JSON Schema. Params are validated against that schema.
- **Trust:** the CLI runs modules because the user ran it in that folder (like `npm run`). The app asks once per workspace before running workspace code, and remembers the answer; untrusted workspaces still open, with module checks skipped and said so.

## Format versions (ADR 0020)

Each file kind has `CURRENT_FORMAT` and a list of upgrade steps (`n → n+1`). Files are upgraded in memory on load; written back only when edited. A file newer than the engine is an error ("made by a newer Rio") and the app refuses to write it.

## The `rio` command

`bin/rio.js` (and `riocomposer` as an alias): with no arguments or a folder, it launches the app on that workspace; with a subcommand it runs headless in Node:

- `rio new workspace <dir> [--name]`, `rio new project <name> [--workspace dir]`
- `rio check [path]` — validate a workspace or project; exit 1 on errors; `--json`
- `rio timeline [project]` — the project as text: tracks, clips with resolved times, markers; `--at <t>` prints the evaluated layers at time t; `--json`

`path` defaults to the current folder; the workspace is found by walking up to `rio.workspace.json`. The CLI entry is built by electron-vite into `out/cli/` and imports nothing from Electron.

## The app

- **Rio view** (left bar): a Workspace widget (workspace name, projects, problems, open/new) and a Timeline widget (the selected project's tracks, clips, resolved times, markers, problems; read-only text in M1).
- The workspace is per window: `rio <dir>` opens it; otherwise the last opened one; recent workspaces in storage.
- Commands (all agent-callable): `rio.openWorkspace`, `rio.newWorkspace`, `rio.newProject`, `rio.workspaceSummary` (hidden), `rio.check` (hidden), `rio.timeline` (hidden), `rio.selectProject`, and the `timeline.*` operations plus `timeline.undo`/`timeline.redo`.
- The host half of a new built-in `rio` owns the engine, the file watcher and the per-project history; the UI half reaches it through `ctx.host.call`.

## Left to later milestones

Nested timelines, drawing backends, the compositor and layer cache (M2); narration runs, alignment providers and persisting last-known marker times (M3); package renaming to the `@riocomposer` npm scope (publishing decision).
