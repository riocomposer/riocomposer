# 0015. Every clip renders to a texture; HTML is a first-class backend

- Status: Accepted
- Date: 2026-12-15
- Amends: 0008 (which listed the HTML backend as "later")

## Context
HyperFrames draws everything with Chrome: layout, typography, SVG, charts, any web library, and LLMs write it fluently. A canvas-only Rio (Ghostlight-style) would be weaker at exactly what explainers are made of: text and charts. But in HyperFrames the web page is the whole world, so video, shaders and effects must squeeze into the page.

## Decision
- **Every clip produces a picture (a GPU texture) for time t, whatever draws it.** The compositor only stacks textures, applies effect and transition shaders, and blends.
- **Backends are equals:** `html` (a page drawn by Chromium), `canvas2d` (code drawing, Ghostlight-style), `video` (WebCodecs), `shader`. Each is used where it is strongest: HTML for text, layout and charts; canvas for procedural graphics; video for footage; shaders for looks and effects.
- **HTML is in from the start, not later.**
- **HTML clips are driven by timeline variables.** For every frame Rio sets CSS custom properties (e.g. `--x`) from the clip's params (literal, keyframes or binding, ADR 0006). So motion the user wants to tweak is data in the timeline, editable by drag or command, while the HTML describes only the look.
- **GSAP stays allowed inside an HTML clip.** Rio moves the clip's own paused timeline to t, so the agent can still write rich motion it already knows. Only motion meant to be edited in Rio needs to be variables.

## Alternatives considered
- Canvas-only (Ghostlight): weaker text and layout; loses what LLMs write best.
- HTML-only (HyperFrames): video, shaders and effects stay second-class.
- HTML "later": explainers are mostly text and charts, so it would be needed first.

## Consequences
- The main technical risk is turning an HTML page into a GPU texture fast and identically every time (an Electron offscreen window, or Chrome's experimental HTML-in-canvas). The spike must test it: one HTML clip driven by a variable, one canvas clip, one shader transition, composited and exported.
- Rio can host HyperFrames-style pages as clips, so it can do everything HyperFrames draws, plus what HyperFrames can't.
