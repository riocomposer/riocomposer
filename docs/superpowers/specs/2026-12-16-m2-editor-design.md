# M2 Editor — design

Date: 2026-12-16. Milestone: M2 in `docs/ROADMAP.md`. The user again handed over every decision ("merge and head on to M2. Again don't ask questions"); everything here is my call, listed at the end for review.

## Intent

M1 made projects text. M2 makes them visible and editable by hand: you see the frame, play it, drag clips on a timeline, change a param in an inspector, and export an MP4. The agent can do every one of those, and can look at the frame it made (ADR 0019).

## Goals / non-goals / anti-goals

- **Goals:** the compositor (ADRs 0008, 0015) with the layer cache (0018); drawing for the built-in modules (rect, text, image) and workspace modules; shader effects and transitions (0009); a Viewport, an editable Timeline and an Inspector; `rio render` and `rio snapshot`; the agent's look-at-frame tool; B1 made in Rio and timed against HyperFrames.
- **Non-goals (M2):** audio (M3); video clips (M5); HTML clips (ADR 0016) move to their own step after this one (see "Left for later"); keyframe curve editing (keyframes are edited at the playhead, not on a graph).
- **Anti-goals:** preview and export drawing differently; a drag that writes a dozen undo steps; an inspector that writes anything other than the operations the agent uses.

## Approaches considered

1. **One compositor package used by the viewport and by a headless render window** (chosen). `packages/compositor` runs in any Chromium page. The app's viewport uses it live; `rio render`/`rio snapshot` start Electron without the workbench, open a hidden window with a small render page, and use the same code. Same code, same pixels (0008).
2. Export from the viewport only. Rejected: the CLI and the agent tool would need the editor open.
3. Render in Node (skia-canvas/headless GL). Rejected: a second drawing path, and HTML clips (0016) need Chromium anyway.

## The format: version 2

Two optional fields on a clip, so the timeline format goes to 2 with an upgrade step from 1 that changes nothing else (ADR 0020's first real use):

- `effects: [{ "module": "blur", "params": { "radius": 8 } }]` — shader passes on the clip's picture, in order. Params may be keyframed like any other.
- `transition: { "module": "wipe", "duration": 0.6, "params"?: {} }` — how this clip arrives over the clip before it on the same track. During its first `duration` seconds the previous clip keeps showing (its last frame held if it has ended) and the transition blends from it to this clip.

## Modules can draw

`defineModule` gains the drawing side:

- **Visual and generator modules:** `draw(dc)` with `dc = { ctx, width, height, params, time, progress, duration, image(src) }`. `ctx` is a 2D canvas context; the module draws its content with its top-left at (0, 0) and returns its size `{ width, height }`.
- **Effects, transitions, generators as shaders:** `shader: "<GLSL body>"`. Inputs `u0` (and `u1` for transitions), `uv`, output `o`, `uProgress` for transitions, `uTime`, and every number param as `u<Name>` (colour params as `vec4`).
- `dynamic: true` when the picture changes with time beyond its params (default false).

**Transform params are the compositor's, not the module's:** `x`, `y`, `scale`, `rotation`, `opacity` (and `anchor`, default centre of the content) are applied on the GPU when the layer is placed. So a square sliding across the screen draws once and is moved 120 times: that is the layer cache (0018) paying off on the most common animation.

The built-in modules (rect, text, image; crossfade, wipe, slide transitions; blur, vignette effects) move from the engine into `@riocomposer/timeline` so the renderer and Node share them; their `draw` is typed against a small structural `Canvas2D` type, so the package still has no DOM dependency.

Workspace modules: the engine already bundles them; it now keeps the bundled code, and the app hands that code to the renderer, which imports it (the same `rio` shim provides `defineModule` and Zod).

## The compositor (`packages/compositor`)

- `new Compositor(canvas, { width, height })`, `setModules(map)`, `setAssets(loader)`, `render(frame)`.
- Per layer: draw into the layer's own canvas → upload as a texture → effects → place with the transform and opacity into the frame. Transitions render both sides and blend them with the transition's shader.
- **Layer cache:** a layer's texture is kept with a key made of its module, its non-transform params, its asset versions, and its local time only if the module is `dynamic`. Same key → no draw, no upload. A pure `planFrame` decides what to draw and is unit-tested; the GL part is checked in the running app and by `rio snapshot` image tests.
- Assets: `image(src)` resolves against the project, then the workspace `assets/`. Loaded once, as `ImageBitmap`, before the frame is drawn.

## The app

- **Shared editor state** (in the Rio built-in): playhead time, playing or not, the selected clip. Commands: `rio.seek`, `rio.play`, `rio.pause`, `rio.selectClip`, so the agent drives them too.
- **Viewport widget:** the frame fitted to the panel, play/pause, frame step, time readout; space toggles play. Playback drops frames when drawing falls behind; it never slows the clock.
- **Timeline widget becomes an editor:** a ruler with the playhead (click/drag to seek), clips as bars; drag a bar to move it, drag its right edge to change its duration; snap to frames and to other clips' edges and markers. A drag is one `timeline.updateClip` on release (one undo step). A clip whose start is an anchor keeps its anchor: dragging changes its `offset`.
- **Inspector widget:** the selected clip's start, duration and params as a `SchemaForm` in patch mode, built from the module's params. A plain param is set with `timeline.setParam`; a keyframed one shows its value at the playhead, and editing it sets a keyframe there. A colour field renderer is added to `@riocomposer/ui`.

## Rendering and the agent's eyes

- `rio render [project] [-o file.mp4]` and `rio snapshot [project] --at <s> [-o file.png]`: `bin/rio.js` starts Electron with `--rio-render=<job.json>`; the main process skips the workbench, opens a hidden window on `render.html`, which loads the project, draws frames with the compositor and encodes MP4 with WebCodecs + Mediabunny (ADR 0014). No audio until M3.
- In the app, `rio.export` runs the same job as a child process, so the editor stays responsive.
- **The agent's eyes:** the Rio host half registers an agent tool, `rio_look`, that snapshots a project at one or more times and returns the images. With `rio.timeline` (text) and `rio.check` (problems), the agent can now see, read and validate its work.

## Left for later

- **HTML clips (ADR 0016) and their fallback:** next step after M2's core, as "M2b"; the compositor's layer model is ready for them (an HTML layer is a texture like any other).
- B2 (a 30-second beat) made in both: after HTML clips, since the HyperFrames version of B2 is HTML.

## Calls I made (for review)

Format 2 with `effects` and `transition` on the clip; transitions belong to the incoming clip and hold the outgoing clip's last frame; transform params applied by the compositor; built-in modules moved to `@riocomposer/timeline`; shaders get number params as uniforms; rendering through a hidden Electron window for CLI, export and the agent; keyframes edited at the playhead; HTML clips deferred to M2b.
