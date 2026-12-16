# Comparing Rio with HyperFrames

Rio aims to be better than HyperFrames (HF) for making and editing videos with an agent. This folder checks that claim at the end of every milestone, with the same videos, the same edits and the same scorecard, so progress can be compared over time.

Write each comparison as `YYYY-MM-DD-mN-<name>.md`: what was compared, the scorecard, screenshots or videos, and what Rio must fix before moving on. Compare against the HF version current at the time, and record its version.

## Reference videos

| | Video | What it exercises |
|---|---|---|
| B1 | **Moving square:** a square slides left and right with an ease, with "Hello World" in it, 10 s (`~/gitp/hyperframes-playground/moving-square`) | Basic motion, text, editing motion |
| B2 | **One explainer beat:** a 30 s narrated beat: a title, a bar chart that builds on the narration, a closing line | Narration timing, charts, text layout |
| B3 | **The first minute of "The Cheapest Material on Earth"** (Ghostlight `apps/videos/src/videos/the-cheapest-material-on-earth/script.md`) | A real explainer end to end: narration, stills, footage, transitions |
| B4 | **A character scene:** a character walks to a drawn spot and says a line | Characters, lip-sync, drawn direction |

## The edit test

The everyday edits a person makes while polishing. For each: can it be done **directly** (drag or inspector), only **through the agent**, or **not at all**, and how long did it take?

| | Edit |
|---|---|
| E1 | Change the ease of a motion |
| E2 | Change how far something moves |
| E3 | Move an element to a new place at a given moment |
| E4 | Change a clip's start and length |
| E5 | Change a font, size or colour |
| E6 | Swap the transition between two scenes |
| E7 | Put an effect (blur, grain, ripple) on one layer |
| E8 | Undo the last three edits, whoever made them |
| E9 | Rewrite a narration line: does everything after it move with it? |
| E10 | Change a reusable component (e.g. a lower-third) once, everywhere it is used |
| E11 | Change the theme of the whole video |
| E12 | Regenerate one voice line or clip without paying for the others again |

## Scorecard

Score each 0 (missing), 1 (worse than HF), 2 (on par), 3 (better than HF), with one line of evidence.

| Area | What is measured |
|---|---|
| Output quality | The videos side by side: does either look clearly better? |
| Editing directly | How many of the edit test's edits are done without the agent |
| Agent | Same brief: first-draft quality, time, corrections needed |
| Render | Seconds to export 10 s of 1080p30; real-time preview fps |
| Determinism | Same t, same pixels; export matches preview |
| Reuse | Fix once, changes everywhere |
| Providers and cost | Which providers can be used with your own keys; cost of B2/B3 |
| Openness | What a user or agent can extend without forking |
