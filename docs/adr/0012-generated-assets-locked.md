# 0012. Generated assets are content-hashed and locked

- Status: Accepted (amended by 0022)
- Date: 2026-12-15

## Context
AI generation (TTS, images, video, lip-sync) is slow, costs money and is not deterministic. Renders must be repeatable.

## Decision
A generator's output is saved as `assets/generated/<hash>.<ext>`, where the hash covers provider, model, inputs and seed, and is recorded in `generated.lock.json`. Same inputs means the saved file is reused, with no new call and no new bill. Rendering never calls a provider. Regenerating is an explicit command that needs approval.

## Alternatives considered
- A hidden cache outside the project: renders would differ between machines, and git wouldn't hold the approved take.

## Consequences
Generated files are committed with the project (large files may later need git-lfs).
