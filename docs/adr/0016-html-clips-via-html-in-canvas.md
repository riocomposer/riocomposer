# 0016. HTML clips render in-process with HTML-in-canvas

- Status: Proposed
- Date: 2026-12-15
- Evidence: [compositor spike](../spikes/2026-12-15-compositor-spike.md)

## Context
ADR 0015 makes HTML a first-class clip backend. The open question was how to turn an HTML page at time t into a GPU texture fast and identically every time.

## Decision
- Each HTML clip is an iframe inside a hidden HTML-in-canvas capture canvas in the compositor's own page. Per frame: set the clip's state (CSS variables from params, or seek its GSAP timeline) → `requestPaint()` → wait for `paint` → `drawElementImage` into a 2D canvas → upload to a WebGL texture.
- Rio provides the HyperFrames host contract (`window.__timelines`), so unchanged HyperFrames pages work as clips, and it disables GSAP's 3D transforms (`force3D: false`) inside clips.
- Rio switches on the `CanvasDrawElement` feature and supports both of its markup forms (`layoutsubtree`, `content="drawable"`), as `@hyperframes/core` does.
- A fallback renderer is required for machines where HTML-in-canvas can't run (Linux, software GPU). Which one is left to the HTML backend's design.

## Alternatives considered
- One Electron offscreen window per clip: stale frames; correct only with frame tokens, then 111 ms per capture (10× slower). Rejected.
- `texElementImage2D` straight into WebGL: not usable in Chrome 156. Revisit when it works.
- Headless-Chrome screenshots (HyperFrames' fallback): slower, and outside Rio's own process.

## Consequences
- 1080p export ran at 2.6× real time with two HTML clips, a canvas clip, an effect and a transition.
- Rio depends on an experimental Chromium API: every Electron upgrade must rerun the HTML-clip checks, and the fallback must exist before Rio ships outside macOS/Windows with GPUs.
- HTML that animates with 3D transforms or `will-change` won't repaint; clips must avoid them, and a lint check should flag them.
