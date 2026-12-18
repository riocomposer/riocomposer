# Keyframe Rows on the Timeline Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each track's animated params as rows of draggable keyframe diamonds under the track, collapsed by default, with ease glyphs and add/remove at the playhead.

**Architecture:** Pure functions in `keyframeRows.ts` (rows, placing, moving, removing, easing, toggling) with tests; `editorState` gains open tracks and a selected keyframe; `TimelineWidget` draws and calls `timeline.setParam`. One new command, `timeline.showKeyframes`.

**Tech Stack:** React, TypeScript, Vitest, `@riocomposer/timeline`.

**Spec:** `docs/superpowers/specs/2026-12-17-timeline-keyframe-rows-design.md`

## Global Constraints

- Track row stays 40 px; property row 20 px.
- Collapsed by default; open state per project in `editorState`, not saved.
- Every edit is one `timeline.setParam` call (one undo step).
- An anchored keyframe keeps its anchor; only `offset` changes.
- `ease` on keyframe i is how the value arrives at i (segment i-1 → i). Missing = linear.
- Status tokens for meaning (`info`, `success`, `warning`, `highlight`), never `chart-N`.
- After each task: `npm run typecheck`, `npm run lint:fix`, `npm run build`, `npm run test`.

## Review Focus

- A keyframe whose anchor no longer resolves: it is skipped in the row, never drawn at 0. (Task 1 test.)
- Dragging a keyframe past a neighbour: the result stays sorted by time. (Task 1 test.)
- Removing the only keyframe: the param becomes the plain value it had, not `undefined`. (Task 1 test.)
- Two clips on one track both keyframing `x`: one `x` row holding both clips' diamonds. (Task 1 test.)
- A keyframe dragged outside its clip: clamped to the clip's span. (Task 1 test.)

---

### Task 1: `keyframeRows.ts`, the pure logic

**Files:**
- Create: `apps/riocomposer/src/builtin-extensions/rio/keyframeRows.ts`
- Test: `apps/riocomposer/src/builtin-extensions/rio/keyframeRows.test.ts`

**Interfaces:**
- Consumes: `snapTo` from `timelineDrag.ts`; `Clip`, `ClipSpan`, `Track`, `Time`, `Ease`, `Keyframe`, `Keyframes`, `isKeyframes`, `isBinding`, `isFollow` from `@riocomposer/timeline`.
- Produces:
  - `type Resolve = (t: Time) => number | undefined`
  - `type PlacedKey = { clipId: string; param: string; index: number; time: number; ease?: Ease }` (index into the param's `keyframes` array; `time` absolute)
  - `type DrivenSpan = { clipId: string; start: number; end: number; label: string }` (`"bind clip.progress"`, `"follow cues"`)
  - `type ParamRow = { param: string; keys: PlacedKey[]; driven: DrivenSpan[] }` (keys sorted by time)
  - `trackRows(track: Track, spans: Record<string, ClipSpan | null>, resolve: Resolve): ParamRow[]`
  - `clipKeyTimes(clip: Clip, span: ClipSpan, resolve: Resolve): number[]` (sorted, unique)
  - `moveKeyframe(clip: Clip, span: ClipSpan, param: string, index: number, delta: number, candidates: number[], threshold: number, fps: number, resolve: Resolve): { time: number; value?: Keyframes }` (`value` undefined when nothing moved)
  - `removeKeyframe(clip: Clip, param: string, index: number): unknown` (new param value)
  - `setEase(clip: Clip, param: string, index: number, ease: Ease): Keyframes`
  - `toggleKeyframe(clip: Clip, span: ClipSpan, param: string, time: number, value: unknown, fps: number, resolve: Resolve): unknown` (removes a keyframe within half a frame of `time`, else adds `{ t: local, value }`)

- [ ] **Step 1: Write the failing tests** in `keyframeRows.test.ts`:
  - `trackRows` on a track with clips `a` (start 0, `x` keyframes t 0 and 1) and `b` (start 2, `x` keyframes t 0.5, `opacity` `{bind:"clip.progress"}`): rows `x` (times `[0, 1, 2.5]`, clipIds `a,a,b`) and `opacity` (no keys, driven `[{clipId:"b", start:2, end:<b end>, label:"bind clip.progress"}]`).
  - an anchored keyframe `{at:"marker:m", offset:0.5}` with marker m at 3 is placed at 3.5; with an unknown marker it is left out.
  - `moveKeyframe` of numeric t 1 (clip at 2) by 0.52 at fps 10 → time 3.5, `t` 1.5; past the next keyframe → `keyframes` re-sorted; by −10 → time clamped to clip start; an anchored one moved by 0.4 → `{at:"marker:m", offset:0.9}`.
  - `removeKeyframe` of one of two → one left; of the only one `{t:0,value:5}` → `5`.
  - `setEase(…, 1, "out")` sets `keyframes[1].ease` to `"out"`; `"linear"` removes the field.
  - `toggleKeyframe` at an existing keyframe's time removes it; elsewhere adds `{t: local, value}` sorted; on a plain-value param creates `{keyframes:[{t:local,value}]}`.

- [ ] **Step 2: Run** `npx vitest run apps/riocomposer/src/builtin-extensions/rio/keyframeRows.test.ts` → FAIL (module missing).
- [ ] **Step 3: Implement** the interfaces above. Moving: snap to candidates (`snapTo`), then to a frame, clamp to `[span.start, span.end]`; numeric `t` becomes `time − span.start` (4 decimals); anchored `t` adds the moved seconds to `offset` (dropping a zero offset). Sort keyframes by resolved time after every change.
- [ ] **Step 4: Run** the test → PASS.

### Task 2: editor state and the `timeline.showKeyframes` command

**Files:**
- Modify: `apps/riocomposer/src/builtin-extensions/rio/editorState.ts`
- Modify: `apps/riocomposer/src/builtin-extensions/rio/commands.ts`

**Interfaces:**
- Produces on `EditorSnapshot`: `openTracks: string[]`, `selectedKey?: { clipId: string; param: string; index: number }`; methods `showKeyframes(track: string | undefined, open?: boolean)` (no track: all tracks of `allTracks` given; `open` omitted toggles one track), `selectKey(key | undefined)` (also selects the clip). `setProject` with a new project clears both.
- Command `timeline.showKeyframes` (not hidden): args `{ track?: string, open?: boolean }`, description "Opens or closes the keyframe rows of a track on the timeline, or of every track when no track is given."; with no track it needs the project's track ids: take them from the current project in the host summary the commands already read.

- [ ] **Step 1:** Add the state and methods; the command.
- [ ] **Step 2:** typecheck, lint, build, test pass.

### Task 3: drawing and editing in `TimelineWidget`

**Files:**
- Modify: `apps/riocomposer/src/builtin-extensions/rio/TimelineWidget.tsx`

**Interfaces:**
- Consumes: Task 1's functions, Task 2's state; `resolveProject(project).time` as `Resolve`; `evaluateAt` (move it from `InspectorWidget.tsx` into `resolveProject.ts` and export it) for the value under the playhead.

- [ ] **Step 1:** A ▸/▾ toggle in the name column when `trackRows` is non-empty; diamonds (`clipKeyTimes`) drawn small on collapsed clip bars.
- [ ] **Step 2:** Open tracks: one 20 px row per `ParamRow`. Header: name, ‹ › (seek to previous/next key time), ◆ (filled when a key is within half a frame of the playhead; runs `toggleKeyframe` on the clip under the playhead on this track, else disabled). Lane: segments between consecutive keys of the same clip, an ease glyph when the segment is ≥ 28 px (click → small menu of `EASES` → `setEase`), `hold` as a step; diamonds (click → `selectKey` + seek; drag → `moveKeyframe` with candidates playhead, markers, the row's other key times and clip edges, threshold 8/zoom); driven spans as striped bars with their label.
- [ ] **Step 3:** Delete/Backspace on the timeline with a selected key → `removeKeyframe`. Every edit is `run("timeline.setParam", { project, clipId, name, value })`.
- [ ] **Step 4:** typecheck, lint, build, test; launch the app on the examples workspace and drive it: open `b1-moving-square`'s square track, drag a diamond, change an ease, add and remove a keyframe, undo three times; screenshot.

### Task 4: demo and docs

**Files:**
- Modify: `../riocomposer-examples/projects/keyframes/README.md`
- Modify: `docs/benchmarks/2026-12-17-m2-editor.md` (the keyframe-rows gap is closed)

- [ ] **Step 1:** README: open a track with ▸ to see its rows; drag a diamond; click the ease glyph; ◆ adds at the playhead.
- [ ] **Step 2:** `rio check` and `rio snapshot` in the keyframes project.
