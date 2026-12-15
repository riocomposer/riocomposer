# 0001. Record architecture decisions as ADRs

- Status: Accepted
- Date: 2026-12-15

## Context
Rio is a large, multi-part project built with an AI agent. Decisions get forgotten or re-argued between sessions unless they are written down where both people and agents can find them.

## Decision
Every architecture decision is recorded as a numbered file in `docs/adr/` (lightweight MADR: Status, Date, Context, Decision, Alternatives considered, Consequences). ADRs are never rewritten: a changed decision gets a new ADR, and the old one is marked `Superseded by NNNN`. `docs/adr/README.md` indexes them. CLAUDE.md points agents here.

*Proposed* means the decision was made by the agent and waits for the user's OK; *Accepted* means the user decided or approved it.

## Alternatives considered
- Keep decisions only in the design spec: one long document, harder to cite and supersede one decision at a time.

## Consequences
Agents read `docs/adr/` before changing the architecture, and add an ADR when they decide something that a future reader would otherwise question.
