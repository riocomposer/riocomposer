# 0017. Markers live in the script text, next to their word

- Status: Accepted
- Date: 2026-12-16
- Amends: 0007 (which anchored times to word ids such as `word:w87`)

## Context
Narration drives timing (ADR 0007): a clip or keyframe anchors to a moment in the voice-over, e.g. a map focusing on Brazil when "Brazil" is said. Anchoring to a word's position (`word:w87`) breaks on the first rewrite: add a word earlier in the line and w87 becomes a different word. HyperFrames has no anchors at all: its agent writes the time as a fixed number, and a changed voice-over must be re-timed by hand or by the agent.

## Decision
- A marker is written **in `script.md`, attached to its word**: `...and one of them is Brazil{#brazil}.`
- On each narration run (TTS or transcription), Rio aligns the words and gives every marker its time. The timeline anchors to the marker: `{ "at": "marker:brazil", "offset": -0.4 }`.
- Markers not tied to a word (a music beat, a cut in footage, a plain time) are declared in the timeline file with their own anchor.
- A marker whose word was deleted is reported ("marker *brazil* lost its word"), never moved silently to 0; it keeps its last time until it is placed again.

## Alternatives considered
- Word ids or word indexes: break on rewrites.
- Matching by word text alone: ambiguous when a word repeats.
- Fixed seconds (HyperFrames): every voice change means re-timing.

## Consequences
Editing the script keeps markers with their words, for people and the agent alike. The script parser and the aligner (M3) own the mapping from tagged words to times; M1 defines the marker syntax and the anchor format.
