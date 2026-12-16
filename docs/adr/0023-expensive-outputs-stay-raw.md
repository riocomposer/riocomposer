# 0023. Expensive outputs stay raw; everything else is derived live

- Status: Accepted
- Date: 2026-12-16

## Context
A transcription could also place the script's markers, and its timed text could be written into the timeline. Both would tie cheap edits to expensive runs: moving `{#brazil}` to another word would need a new transcription, and each new voice-over would rewrite the file the user and the agent are editing.

## Decision
- A step writes only what needs it. The `align` step writes the words and their times (`narration/words.json`), nothing more.
- Markers and cues come from the user's own writing (`Brazil{#brazil}`, ADR 0017; `Brazil{focus=BR}`, ADR 0024). Rio joins them to the word times deterministically each time it loads the project, so moving a marker in the script costs nothing.
- Timed text is shown on the timeline but not stored in it. A **narration track** points at the step's outputs (`{ "kind": "narration", "source": "narration" }`), shown as the waveform with its words in place, and a clip reads the words through an explicit input, e.g. a subtitles clip's `"words": { "from": "track:voice" }`.

Each layer then has one owner: the step owns the word times, the script owns markers and cues, and the clip owns what happens at a cue. Rewriting the voice-over keeps the cues, moving a cue does not regenerate the voice, and replacing a clip keeps both.

## Alternatives considered
- The transcription places markers: every marker change costs a run.
- Timed text inside `main.rio.json`: large machine-written data in the hand-edited file, and a regeneration that overwrites it.

## Consequences
The timeline gains a narration track kind and a `from` input for params (M3). Only changing the spoken words makes narration stale.
