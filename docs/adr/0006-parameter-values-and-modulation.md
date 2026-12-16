# 0006. Parameters are value, keyframes or binding

- Status: Accepted (amended by 0024)
- Date: 2026-12-15

## Context
Explainers need things that "pulse with the voice", "appear on this word", "ease in". ADR 0003 puts modulation into the parameter model.

## Decision
Every module parameter value is one of:
- a literal;
- `{ keyframes: [...] }` with easing;
- `{ bind: <source>, map? }`, where sources are time, word/beat/time events and narration loudness.

Module parameter schemas are Zod (`@riocomposer/core` `schema`), so the inspector (`SchemaForm`) and Monaco both get them.

## Alternatives considered
- A separate modulator list per clip (Bitwig): more powerful, not needed yet.

## Consequences
Every renderer reads parameters through one evaluator, so new sources are added in one place.
