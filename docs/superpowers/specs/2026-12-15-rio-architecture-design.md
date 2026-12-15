# Rio architecture — design and roadmap

## Context

Riocomposer today is a generic workbench (views, dockable widgets, commands, Monaco settings, the pi agent) with no video features. The goal is to make it **Rio, an AI video editor** in the spirit of HyperFrames, but closer to a full video editor, with no subscription (the user brings Claude Code SDK or API keys for LLMs, TTS, video generation…). Everything about a project is text an LLM can read and write.

Recon behind this design:
- **HyperFrames** (`~/gitp/hyperframes`): project = folder of HTML; compositions with `data-start/duration/track-index`, nestable; GSAP timelines are kept paused and moved to an exact time for preview and render. "Components" are copy-in snippets (`registry/`, ~450) plus text variables — not typed, reusable modules. Shaders exist only as 14 WebGL scene transitions that capture the DOM as images (`packages/shader-transitions`). Storyboards are `STORYBOARD.md` + `boards/storyboard.html` + stills, shown in a Storyboard tab.
- **Ghostlight** (`~/gitp/ghostlight`): Motion Canvas fork. Typed node components with signals (`apps/videos/src/components/World/World.tsx`), code-first generator scenes, `timeEvents` in `.meta.json`, canvas-only, no clip/track model.
- The shared law: **project text at time t → exactly one frame.** Every feature must respect it; AI generation respects it only if its outputs are saved and reused, never regenerated on render.

## Decisions made with the user

1. **First target: explainer / talk videos** (e.g. "The Cheapest Material on Earth"). The agent drafts, the user polishes. Characters, lip-sync and footage-heavy editing come later, but nothing may block them.
2. **Modularity only where it solves a real problem, and built professionally.** Applied: typed reusable modules — yes; modulation — yes, as part of the parameter model (value | keyframes | binding), not as its own engine; node graph — no, for now.
3. **Polishing = direct manipulation + the agent**, on the same files, never fighting each other. The agent may use code (file edits) or commands; neither is forced.
4. **Approach C**: timeline document as the truth + code modules + Rio's own GPU compositor.

## Approaches considered

| | Approach | Why not / why |
|---|---|---|
| A | HTML is the video (HyperFrames) | LLM-native and quick, but canvas drags are hard to write back into hand-written HTML, `<video>` can't reliably land on an exact frame, and shaders need DOM-to-image capture. |
| B | Code is the video (Ghostlight) | Strong typed modules, but the timeline comes from code, so drags in the editor can't be saved back. Breaks decision 3. |
| **C** | **Timeline doc + code modules + own compositor** (chosen) | The only one where drag-to-edit, agent edits and git all work on the same files. Costs the most: compositor and exporter are real engineering. |

## Goals / non-goals / anti-goals

- **Goals:** text-first, LLM-friendly projects; deterministic render; reusable workspace modules (transitions, effects, components, themes); narration-driven timing; bring-your-own providers; every capability is a command the agent can run.
- **Non-goals (for now):** node-graph patching, stacked LFO modulators, real-time collaboration, cloud rendering, subscription/billing.
- **Anti-goals:** a format only the editor can write; AI outputs regenerated (or billed) on every render; a module system nobody needs yet; a second markdown renderer or command system beside Rio's own.

## Architecture

### Workspace on disk (my call)
```
my-workspace/
  rio.workspace.json         workspace settings, providers ($ENV key refs)
  modules/                   shared TS modules: transitions/ effects/ components/ themes/
  assets/                    shared media
  skills/                    agent skills (markdown)
  projects/<name>/
    project.rio.json         format, fps, theme, root timeline
    script.md                narration, beats marked like [S01]
    STORYBOARD.md            plan (HyperFrames format is a good base)
    timelines/*.rio.json     the main timeline + nested compositions
    modules/                 project-local modules
    assets/  assets/generated/<hash>.<ext> + generated.lock.json
```
JSON (not YAML) because Rio already has Monaco + generated JSON Schema (`builtin-extensions/settings/settingsSchema.ts` pattern), so every project file gets autocomplete and validation. The workspace replaces nothing in `~/.riocomposer`; that stays app config.

### Document model
- Timeline = tracks → clips. Clip = `{ id, module, start, duration, params }`; `module` names a workspace or project module, or another timeline (a nested composition, giving reuse like HyperFrames' sub-compositions).
- **Time** = seconds, or an anchor `{ at: "word:<id>" | "event:<name>" | "clip:<id>.end", offset }`. Anchored to narration, so rewriting a line moves everything after it.
- **Param value** = literal | `{ keyframes: [...] }` | `{ bind: <source>, map? }`. Sources: time, word/beat events, narration loudness. This is the "modulation" — no separate engine.
- Schemas: Zod via `@riocomposer/core` `schema`; a module's params schema extends the document schema so Monaco and `SchemaForm` (inspector) both get it for free.
- Time stored in seconds, snapped to frames at evaluation (fps per project).

### Operations (how user and agent edit)
- New package `packages/timeline`: pure `applyOp(doc, op) → { doc, inverse }` (same style as `renderer/workbench/layout/layoutModel.ts`), `evaluate(doc, t) → layer list`.
- Each op is a command (`timeline.moveClip`, `timeline.setParam`, `timeline.insertClip`, …) with `args` schema; writes carry `approval: "agent"` + `describe(args)` so `runAsAgent`/`ApprovalService` handle them. Editor drags call the same commands, so undo/approval work the same everywhere.
- Direct file edits by the agent: a file watcher validates → replaces the doc → records an undo entry; invalid files show errors and keep the last good state.

### Modules
- `defineModule({ id, kind: "visual" | "transition" | "effect" | "audio" | "generator", params, backend, ... })` exported from a TS file in `modules/`.
- Loaded by bundling with esbuild in the host (`ExtensionHost` area), hot-reloaded on save. Workspace code runs, so a **workspace trust** prompt (like VS Code's) gates it.
- Determinism contract: output depends only on (params, t, assets, seed); a seeded RNG is supplied; no clock or network.
- **Drawing backends:**
  - `canvas2d` — render(ctx, params, t); later, optionally Ghostlight's 2D nodes (Txt, Layout, Code) as a richer scene graph.
  - `shader` — a GLSL fragment shader; params become uniforms (so they can be modulated). **Transition** = 2 input textures + `progress`; **effect** = 1 input; **generator** = 0 inputs. This is how shaders are supported.
  - `video` (built-in) — WebCodecs decode for exact frames.
  - `html` (later) — offscreen-rendered HTML for rich layouts where LLMs shine.

### Compositor, preview, export
- WebGL2 compositor in the renderer: `evaluate(doc, t)` → each active layer renders into a texture → effects/transitions as shader passes → composite. **The same code for preview and export.**
- Preview: real-time playback that drops frames when it falls behind. Export: offline, frame by frame, in a hidden window so the UI stays live; WebCodecs `VideoEncoder` + an MP4 muxer (Mediabunny) with ffmpeg as fallback.
- Audio: Web Audio for preview, `OfflineAudioContext` mix for export.

### Narration backbone
`script.md` → TTS provider → audio + word timestamps (provider timestamps, or forced alignment) → words become anchors on the timeline. Beat markers (`[S01]`) map to storyboard frames.

### Providers and generation
- Provider registry in the host: `llm` (pi, existing), `tts`, `image`, `video`, `lipsync`. Keys are `$ENV_NAME` references, like `agent.endpoint` today.
- A generator clip's output is stored as `assets/generated/<hash>` and recorded in `generated.lock.json` (provider, model, inputs, seed). Same inputs → no new call, no new bill. Regenerating is an explicit command with approval.

### Agent
Existing tools (`riocomposer_list_commands`, `run_command`, `propose`, `screenshot`) plus file edits. Workspace `skills/` hold how-to-make-an-explainer knowledge. The storyboard flow (plan → stills → approve → build) is adopted from HyperFrames, with Approve as a real command instead of copying a message.

## Roadmap — separate sub-projects, each with its own design + plan

0. **Spike — done 2026-12-15, succeeded** ([report](../../spikes/2026-12-15-compositor-spike.md), ADR 0016): WebGL2 compositor + one canvas module + one shader transition + `evaluate(t)` + 10 s MP4 export via WebCodecs. Proves the riskiest part before building on it.
1. **Foundations:** open a workspace; file layout; document schema; `packages/timeline` (ops, evaluate); ops as commands; module contract + loader + trust.
2. **Editor:** Viewport widget (compositor), Timeline widget, Inspector (`SchemaForm` from module params); built-in modules: text, image, shape, crossfade + a few shader transitions.
3. **Narration:** TTS provider, word timestamps, word anchors, audio playback/mix.
4. **Export.**
5. **Agent workflow:** skills, storyboard view + Approve, "draft an explainer from script.md".
6. **Video clips** (WebCodecs) + transitions/effects library.
7. **Generation:** image/video providers, lock file, regenerate.
8. **Characters, lip-sync, drawn instructions.**

Milestone that proves Rio: the first minute of "The Cheapest Material on Earth" made in Rio, polished by hand and by the agent, exported to MP4.

## Left open (decide in each sub-project)
- TTS provider and alignment method (sub-project 3).
- Whether to reuse Ghostlight's 2D scene graph as a backend (sub-project 2).
- WebGPU instead of WebGL2 later; HTML backend details.

## Calls I made (check these)
JSON files; workspace layout above; seconds + frame snapping; a new `packages/timeline`; esbuild module loading with workspace trust; WebGL2 first; Mediabunny/WebCodecs export with ffmpeg fallback; generated assets committed with a lock file; spike before foundations.

## Architecture Decision Records (requested by the user)

Under `docs/adr/` in riocomposer, one file per decision, numbered and never rewritten. A changed decision gets a new ADR that marks the old one `Superseded by NNNN`. Format (lightweight MADR): **Title, Status (Accepted / Proposed / Superseded), Date, Context, Decision, Alternatives considered, Consequences.** `docs/adr/README.md` indexes them, and CLAUDE.md gains one line pointing at `docs/adr/`, so the agent reads them before changing the architecture.

First batch (2026-12-15). *Accepted* = decided with the user; *Proposed* = my call, waiting for the user's OK:
- 0001 Record architecture decisions as ADRs — Accepted
- 0002 Explainer/talk videos are the first target; agent drafts, user polishes — Accepted
- 0003 Modularity only where it solves a real problem (typed modules yes, modulation via params, no node graph yet) — Accepted
- 0004 Timeline document is the source of truth; modules are code (Approach C, vs A/B) — Accepted
- 0005 User and agent edit through the same typed operations (commands) and direct file edits, both validated — Accepted
- 0006 Parameters are value | keyframes | binding (modulation model) — Proposed
- 0007 Time is seconds or a narration/event anchor; narration drives timing — Proposed
- 0008 Own WebGL2 compositor, the same code for preview and export — Proposed
- 0009 Shaders: transition = 2 inputs + progress, effect = 1, generator = 0; params become uniforms — Proposed
- 0010 Workspace layout and JSON project files — Proposed
- 0011 Workspace modules are bundled with esbuild, hot-reloaded, gated by workspace trust — Proposed
- 0012 Generated assets are content-hashed and locked; never regenerated on render — Proposed
- 0013 Bring-your-own providers with `$ENV` key references — Proposed
- 0014 Export via WebCodecs + Mediabunny, ffmpeg fallback — Proposed

Later sub-projects add ADRs as they decide things (e.g. the TTS provider, reusing Ghostlight's 2D nodes).

## Next steps once approved
1. Save this as `docs/superpowers/specs/2026-12-15-rio-architecture-design.md` in riocomposer, write the ADRs above, add the CLAUDE.md pointer, and commit.
2. Run the spike (sub-project 0) if approved; bring back what it teaches, and record it as an ADR if it changes a decision.
3. Brainstorm + write the plan for sub-project 1 (Foundations) via superpowers:writing-plans.

## Verification
- This design: the user reviews and approves it.
- Spike: play a 10 s timeline in the viewport with a canvas clip, a shader transition and a second clip; export to MP4; the exported frame at t matches the preview at t.
- Each later sub-project: its own tests (`npm run test`), `typecheck`, `lint:fix`, `build`, and the agent driving the feature through commands.
