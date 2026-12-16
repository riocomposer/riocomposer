# 0027. An effect module used as a clip is an adjustment clip

- Status: Accepted
- Date: 2026-12-16

## Context
Effects (ADR 0009) could only sit inside one clip (`clip.effects`). The user wanted to filter a stretch of the whole video, everything under a point in the stack, like Premiere's adjustment layers and DaVinci's adjustment clips, and asked whether that needs its own kind of track.

## Decision
- A clip whose module is an **effect** is an **adjustment clip**: while it lasts, its shader runs on everything the tracks below it drew, and the tracks above draw on top. Its own `effects` run after it. It has no transform and no transition.
- It goes on **any track**, not a special kind of track. `timeline.addAdjustment` puts one at the playhead on the front track (or a new `adjust` track when that one is busy).
- The same module works both ways: inside one clip, or as an adjustment clip.
- The compositor builds a frame offscreen only when it has an adjustment clip, so frames without one cost nothing extra.
- Shaders get a uniform for each number, boolean or colour param without declaring it (`u<Name>`), as ADR 0009 promised; a module may still declare its own.
- On the timeline, clips are coloured by what their module does: visual clips blue, adjustment clips green and striped, a missing module red; a transition is a ramp at the start of the incoming clip.

## Alternatives considered
- Adjustment tracks (DaVinci's split between kinds of track): more for the user and the agent to know, and moving an adjustment between "layers" would mean moving tracks.
- Masks and blend modes on adjustments: wanted later (M5), not needed for the first use.

## Consequences
"Go black and white from this marker to that one" is one clip of `grade` with `saturation: 0`, and its params can follow cues (ADR 0024). Before this, effects with params (blur, vignette, wipe) never compiled, because their uniforms were not declared; nothing had used them yet.
