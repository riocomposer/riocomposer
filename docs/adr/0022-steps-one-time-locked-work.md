# 0022. Steps: one-time work that produces files, recorded in a lock

- Status: Accepted
- Date: 2026-12-16
- Amends: 0012 (which covered generated media only)

## Context
Voicing a script, aligning its words, generating an image or a video, removing a background and translating subtitles share one shape: they are slow or paid, not fully deterministic, and their output should be kept and reused. ADR 0012 covered generated media; timing data (`words.json`) has the same needs.

## Decision
- A **step** takes input files and settings, runs a contributed implementation (ADR 0021) with a provider (ADR 0013), and writes output files.
- Every run is recorded in `generated.lock.json`: the step, provider, model, settings, seed, a hash of each input and the outputs it wrote.
- Steps chain through their files, like a small build system: `script.md → voice → narration.wav → align → words.json`.
- When an input changes, the step is shown as **stale**. It never reruns by itself, because a run may cost money. Running a step is a command with `approval: "agent"`, so the agent asks first; the CLI can run it headless.
- Rendering never runs a step (ADR 0012 still holds).

## Alternatives considered
- One mechanism per feature (narration here, generation there): the same caching, staleness and approval written several times, differently.
- Rerunning stale steps automatically: surprising bills and changing takes.

## Consequences
Generation (M6) reuses what narration (M3) builds. Outputs are committed with the project.
