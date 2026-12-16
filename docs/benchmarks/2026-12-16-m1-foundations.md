# M1 comparison: Rio's foundations vs HyperFrames (2026-12-16)

M1 has no editor and draws nothing, so this compares what can be compared: how the edits E1–E4 are made, how timing survives a rewritten narration (E9, early), and how a project is checked. HyperFrames side: the B1 page in `~/gitp/hyperframes-playground/moving-square/index.html` (HF CLI 0.10.46), read, not edited. Rio side: the B1 timeline in `packages/engine/src/engine.test.ts` and the running app on a scratch workspace.

| Edit | HyperFrames | Rio | Score |
|---|---|---|---|
| E1 ease | Change the `ease` string inside a GSAP call in the page's script. | `timeline.setParam`, or the `ease` field of a keyframe in the JSON. Test: "E1". | 2 |
| E2 how far | Change `x: 1320` in the GSAP call. | `timeline.setParam` (keyframe values). Test: "E2". | 2 |
| E3 move at a moment | Add a GSAP tween at an absolute second. | A keyframe at clip-local seconds or at a marker. Test: "E3". | 2 |
| E4 start and length | Change `data-start`/`data-duration`; **the clip's GSAP tweens stay at their absolute seconds** (the star's are placed at 4 in the script), so they must be moved too, by hand or by the agent. | `timeline.updateClip`: keyframes are clip-local and the star starts at `clip:square.end`, so both move with it. Test: "E4". | 3 |
| E9 rewrite a line (early) | Times are numbers; after new narration the agent re-times from the transcript. | `Brazil{#brazil}` in the script; rewriting the line moved the marker 4.6 s → 6.0 s and the label followed, live in the app, with no edit to the timeline. | 3 |
| Checking a project | `npx hyperframes lint` (HTML/GSAP rules). | `rio check`: schema paths, unknown markers/clips/modules, anchor circles, each param against its module's schema, lost narration words. | 2 |
| Undo | The studio's and the editor's own. | Every operation and every outside file edit is one undo step (`timeline.undo`). | 2 (until E8 at M2) |

**Takeaways:** where both can do an edit, they are on par; Rio's lead so far is timing that follows its cause (clip ends, narration words) instead of numbers someone must keep in step. Not yet compared: anything visible (M2).

**Owed from M0, still owed:** a like-for-like B1 render timing (needs the compositor, M2).
