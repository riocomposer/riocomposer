# 0033. Compositions are modules built in the editor; beats let the placing clip say when

- Status: Proposed
- Date: 2026-12-19
- Amends: 0010 (which promised that a clip's `module` can name another timeline, and never said how)

## Context
A real explainer is long (an hour, hundreds of pieces) and is assembled from parts: a chart, a title card, a scene. Before this, a project had one timeline. The B2 cement chart was 20 hand-placed tracks on it, and its stages (China, then India…) sat at fixed keyframe times. Nothing could be reused, and a stage could not be put on a word of the narration without moving every keyframe after it.

Two questions had to be answered together: what such a part is, and how the timeline placing it triggers its stages ("bring up India now").

## Decision
- **A composition is a timeline file in the project's `timelines/`** (`timelines/<id>.rio.json`, the same schema as the main timeline). Its id is its file name. The main timeline (the project's `timeline`) is the main composition and is not placeable. A composition uses the project's size and fps, and does not see the script's markers. It is resolved on its own, so it can be reused anywhere.
- **A composition is a module.** A clip places it with `"module": "<id>"`, exactly as it places a code module (`.ts`) or a page (`.html`, ADR 0028). Its params are the transform params (x, y, scale, rotation, opacity); its effects and transition apply to the whole picture. Nothing is renamed: "module" means anything a clip can place, and a composition is a module built in the editor rather than written as code. A composition and a module with the same id is an error (the composition wins).
- **It is drawn as one layer** (ADR 0015). `evaluate` puts the composition's layers on the clip's layer as `children`, with ids under the clip's (`chart/china-bar`), and the compositor draws them into the clip's own texture. The group's cache key is its children's, so a held composition is one cached picture (ADR 0018). A composition that places itself, directly or through others, is reported and not drawn there.
- **Beats.** A marker in a composition with `"beat": true` is a beat. What happens after a beat is anchored to it, as anything is anchored to a marker: `"start": { "at": "marker:india" }`.
- **The placing clip says when each beat comes:** `"beats": { "india": { "at": "marker:india" } }`. A number means seconds from the clip's start; an anchor is resolved in the placing timeline, usually on a script word. Time inside the composition (`compositionTime`, a pure function):
  - It plays at normal speed from 0.
  - At a beat with a time, it holds on the frame before the beat until that time, then plays on from the beat. What starts at the beat first shows on the word.
  - A beat with no time is played straight through, so a clip with no `beats` simply plays the composition.
  - A beat timed before the composition reaches it jumps to it, and `rio check` warns that what leads up to it is cut.
  - After its last clip ends, it holds its last frame.
- **Editing.** Each composition has its own undo history in the host. The editor shows one composition at a time (`rio.openComposition`), and every `timeline.*` command takes an optional `composition`, defaulting to the open one. The Compositions widget (left bar) lists them, opens them, and places one by dragging it onto the timeline or pressing its +. `rio.compositions` lists them for agents, and `rio.newComposition` creates one. Renders always draw the main timeline.
- The timeline format becomes 4 (marker `beat`, clip `beats`). A format-3 file is already valid format 4.

## Alternatives considered
- **A positional "next" event:** the placing clip lists times, and each advances to the next stop. Simpler to write, but inserting a stage in the composition shifts every later trigger. Named beats survive it, and an LLM edits them more reliably.
- **Time-stretching between beats:** map each beat to an outer time and stretch the segments between them. There is no freezing, but every animation speeds up or slows down with the narration, which looks wrong for builds such as a bar growing.
- **Cues (ADR 0024) for stages:** a cue gives a param a value, but a stage is a span of animation, not a value. Driving a composition's time from a param would hide its timing from `rio check` and the timeline.
- **Flattening compositions into the parent's layers:** no texture per group, but the clip's opacity, effects and transitions could not apply to the whole group.
- **Renaming "module" to "component":** a clearer word, but a large rename across the file format, the SDK, the docs and the demos, for no change in behaviour.
- **Putting compositions in `modules/` (to share them across projects):** later, maybe. For now they are the project's own, in `timelines/`, where ADR 0010 and the design already put nested compositions.

## Consequences
- A long video can be built from parts, and a part's stages follow the narration: rewrite a line and its stages move with the words (the reference case of ADR 0017, now for whole charts).
- Compositions have no params of their own yet: the same chart with other data is a copy. Exposed params (a clip giving `values` to a composition's clips) are the next step, and will need a new kind of param value.
- A composition placed many times is evaluated once per placement per frame; nothing is shared between placements yet.
