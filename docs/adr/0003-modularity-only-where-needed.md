# 0003. Modularity only where it solves a real problem

- Status: Accepted
- Date: 2026-12-15

## Context
The user likes Bitwig's modularity (modulators on any parameter, everything a module) but does not want "a solution without a problem". Rio must still be professionally built.

## Decision
- **Typed, reusable modules: yes.** Transitions, effects, components and themes are code modules in the workspace, reused across projects. Real need: the same lower-third, chart style, transition and theme across every explainer, fixed in one place.
- **Modulation: yes, as part of the parameter model** (ADR 0006), not a separate modulation engine.
- **Node graph: no, for now.** Nothing in an explainer needs it, and it would make projects much harder for an LLM to read and write.

## Alternatives considered
- Bitwig-style stacked modulators (LFOs, envelopes) from day one.
- A patching graph as the project (Bitwig Grid, TouchDesigner).

## Consequences
Every new module kind or modulation source must name the video problem it solves. Stacked modulators or a graph can be added later by a superseding ADR.
