# Keyframe rows on the timeline (design, 2026-12-17)

**Why.** In the M2 comparison the user found HyperFrames' Studio shows every animated property as a row of diamonds under its element, editable in place, while Rio's keyframes can only be seen in the Inspector. Rio should have the rows too, in a denser, more professional look than HF's roomy one. Because Rio's keyframes are data (HF's are drawn from GSAP code, so its rows miss repeats and staggers), Rio's rows can show every keyframe there is.

**Approved by the user** (the sketch and the points below, in chat).

## What it is

```
00:00:00      0s     1s     2s     3s     4s     5s
▾ square     [square ◆·····◆·····◆·····◆·····◆]
    x  ‹◆›    ◆──╱──◆──╲──◆──╱──◆──╲──◆
▸ label      [hello  ◆·····◆·····◆·····◆·····◆]
▸ star                               [star ◆··◆·········◆]
```

- **Row heights**: a track stays 40 px (the user: the tracks were already compact; 28 px was tried and reverted); a property row is 20 px.
- **Collapsed by default.** A collapsed track shows small diamonds on its clip bars, where any of the clip's keyframes are. ▸ (shown only on a track with an animated clip) opens the track's property rows.
- **A property row** for each param that is keyframed, bound or followed in any clip of the track, in the order the params first appear. Its header: the name, ‹ › to go to the previous or next keyframe of that row, and ◆ to add a keyframe at the playhead with the value there (filled when one is under the playhead: then it removes it). Adding is only for the clip under the playhead on that track.
- **Diamonds**: a keyframe at its absolute time (clip start + `t`, or the anchor's time). Click: select it and move the playhead there. Drag: move it, snapped to the playhead, markers, the other keyframes of the row and clip edges, then a frame; it stays inside its clip. An anchored keyframe keeps its anchor; only its offset changes, as with clips. Delete/Backspace removes the selected keyframe; removing the last one sets the param to the value it had.
- **Segments**: the line from one keyframe to the next carries the next keyframe's `ease` (Rio stores how a value arrives) as a small glyph when there is room; `hold` is drawn as a step. Clicking the glyph opens a menu of the five eases.
- **Bound or followed params**: a striped bar over the clip saying `bind clip.progress` or `follow cues`. Nothing to drag.
- **Edits are `timeline.setParam`**: each is one undo step, and the agent already can do all of it. One new command, `timeline.showKeyframes { track?, open? }`, opens or closes a track's rows (all tracks when no track is given), since everything Rio does is a command.
- **Demo**: `riocomposer-examples/projects/keyframes` README says what to look at.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Rows inside the existing DOM timeline, reusing its zoom, scroll, snapping (`snapTo`) and drag pattern | Fits what exists; DOM is fast enough at these counts |
| B | Redraw the timeline on a canvas | Faster for thousands of keyframes, but throws away the working widget for no present need |
| C | Keyframes only in a separate "graph" panel | Not what was asked; keeps them away from the clips |

## Calls I made

- Collapsed by default (B2 has 15 animated tracks; open, it would double the height). Open state is per project in `editorState`, not saved.
- One row per param across the track's clips, not per clip, so a track stays one block.
- A keyframe can't be dragged outside its clip (its value would never show).
- Selecting a keyframe also selects its clip, so the Inspector shows it.
- Pure logic (rows, placing, dragging, adding, removing, the ease change) lives in a tested `keyframeRows.ts`; the widget draws.

## Not now

A curve editor, multi-select, copy and paste of keyframes, dragging values (only times are dragged; values are set in the Inspector).
