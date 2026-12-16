# 0018. The compositor caches layers, keyed by their evaluated inputs

- Status: Accepted
- Date: 2026-12-16

## Context
The spike measured ~8 ms per HTML clip per frame. A few HTML clips on screen exceed the 33 ms budget of 30 fps preview. Rio's rule that the same inputs give the same picture (ADRs 0008, 0011) makes reuse safe.

## Decision
- Each layer's output texture is cached under a key made from everything it depends on: module, evaluated params at t, the clip's local time when the module uses it, asset versions, seed.
- A layer whose key is unchanged since the last frame reuses its texture; a still title costs nothing. Effects and transitions cache the same way, keyed by their inputs' keys.
- Modules declare whether their output depends on time beyond their params (an animation inside an HTML page does; a static card does not).
- A small frame cache keeps recently seen frames, so scrubbing back is instant.

## Alternatives considered
- Redraw everything every frame (HyperFrames): simple, but preview speed falls with every HTML clip.
- Rendering preview at lower resolution only: useful too, but doesn't remove the per-clip cost.

## Consequences
Built into the compositor from M2. A module that lies about its dependencies shows stale pictures, so the cache key must be derived by Rio, not written by the module, wherever possible.
