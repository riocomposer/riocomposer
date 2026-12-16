# 0024. Markers can carry cues; a clip follows them, and its module moves between them

- Status: Accepted
- Date: 2026-12-16
- Amends: 0006 (adds a fourth kind of param value)

## Context
An explainer is a series of beats: focus on Brazil, then the UK, then Brazil again. With keyframes alone, each beat is several keyframes inside one clip, and values that cannot be blended (a country code) jump from one to the next. The beat itself is not visible anywhere.

## Decision
- A marker can carry a **cue**, a small payload: `{ "id": "u1", "at": 9.2, "cue": { "focus": "GB" } }`. In the script: `Brazil{focus=BR}` (a word marker with a cue).
- A param can **follow** the cues: `"focus": { "follow": "cues", "transition": 1.2 }`. It takes, in time order, the value each marker's cue gives for that param's name. Clips that do not follow ignore markers; nothing reacts implicitly.
- At time t the module receives the value as it is between two cues: `{ from, to, progress }`, so it decides how to move from one to the next (the world map flies out and back in). Numbers and colours may still be blended by Rio when the module does not ask for the pair.
- `rio check` reports a cue value the module does not accept (`focus: "XX"`), and a cue no clip follows.

## Alternatives considered
- Any module reacting to any marker it recognises: adding a beat is easy, but nothing in the clip says why something happened, for people, the agent or `rio check`.
- Keyframes only: verbose, and discrete values cannot transition.

## Consequences
Adding a beat is one marker, the easiest edit for an LLM to get right. The timeline can draw which clips follow which markers.
