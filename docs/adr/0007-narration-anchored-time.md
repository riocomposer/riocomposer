# 0007. Time is seconds or an anchor; narration drives timing

- Status: Accepted (amended by 0017)
- Date: 2026-12-15

## Context
In an explainer, timing comes from the voice. Hard-coded seconds break every time a line is rewritten.

## Decision
A time is either seconds or an anchor `{ at: "word:<id>" | "event:<name>" | "clip:<id>.end", offset }`. Narration (TTS with word timestamps) produces word anchors; `[S01]`-style beat markers in `script.md` map to storyboard frames. Times are stored in seconds and snapped to frames (project fps) at evaluation.

## Alternatives considered
- Integer frames: ties the document to one fps.
- Seconds only: rewrites shift nothing after them.

## Consequences
Evaluation resolves anchors before drawing; a missing anchor is a validation error, not a silent zero.
