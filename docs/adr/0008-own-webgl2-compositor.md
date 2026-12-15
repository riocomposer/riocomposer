# 0008. Rio's own WebGL2 compositor, the same for preview and export

- Status: Proposed (amended by 0015)
- Date: 2026-12-15

## Context
ADR 0004 needs a renderer that mixes canvas drawing, video frames and shaders, and gives the same frame in preview and export.

## Decision
A WebGL2 compositor in the renderer: `evaluate(doc, t)` gives the active layers; each module draws into a texture through its backend (`canvas2d`, `shader`, `video` via WebCodecs, later `html`); effects and transitions are shader passes; layers are composited. Preview plays in real time and drops frames; export draws every frame offline in a hidden window. Audio: Web Audio in preview, `OfflineAudioContext` for export.

## Alternatives considered
- WebGPU first: better long term, less mature in practice; can supersede this later.
- Headless-browser screenshots (HyperFrames): slow, and DOM-bound.

## Consequences
A throwaway spike proves this first (roadmap step 0).
