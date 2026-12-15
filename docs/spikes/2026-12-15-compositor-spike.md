# Spike: the compositor, HTML clips and export (2026-12-15)

Throwaway code: `~/gitp/rio-spike` (standalone Electron 45.7 / Chrome 156, macOS, Apple GPU). Not part of the product.
Decisions it led to: [ADR 0016](../adr/0016-html-clips-via-html-in-canvas.md). It supports ADRs 0004, 0006, 0008, 0009, 0014 and 0015.

## Question

Can Rio draw one frame from a timeline document at any time t, mixing an HTML clip (a real HyperFrames page), an HTML clip driven by timeline variables, a code-drawn canvas clip, a shader effect and a shader transition, and export it to MP4 fast and identically to the preview?

## What was built

- **Timeline document** (JSON in `compositor.js`): 2 tracks, 4 clips, 1 transition, 1 effect; params as literals or keyframes with eases.
- **`evaluate(doc, t)`**: pure; returns the layers active at t with every param resolved (transition progress included).
- **WebGL2 compositor**: each layer → texture → effect passes → transition pass → premultiplied blend onto the frame.
- **Backends**: `html` (iframe drawn with HTML-in-canvas), `orbit` (Canvas 2D, seeded RNG), `wave` (effect shader, 1 input), `radialWipe` (transition shader, 2 inputs + progress).
- **Clips**: the user's HyperFrames project (`moving-square`) unchanged, moved by its own GSAP timeline, with a wave shader on top; a title card moved by `--x` / `--opacity` set from keyframes; a particle canvas whose hue follows keyframes.
- **Export**: every frame rendered offline, encoded with WebCodecs (H.264) and muxed by Mediabunny.

## Results

| Check | Result |
|---|---|
| Same t rendered twice, in a different order | Pixel-identical (SHA-256) at 0.5, 2.0, 5.5, 8.0 s |
| Export vs preview at 2.0 / 5.5 / 8.0 s | PSNR 40.7 / 39.8 / 39.2 dB (H.264 loss only) |
| 10 s, 1080p30 export | **3.9 s (2.6× real time)**: 13 ms/frame, of which HTML paint ~8 ms per clip, compositing + encode the rest |
| HyperFrames page as a clip | Works unchanged, given `window.__timelines` and `gsap.config({ force3D: false })` |
| Shader effect on an HTML layer | Works (HyperFrames itself can't do this) |
| For reference: `npx hyperframes render` of the same project | 1.2 s capture for one page, no compositing (13 s wall time with launch) |

## What failed, and why it matters

1. **Offscreen windows** (one Electron offscreen `BrowserWindow` per HTML clip, `paint` event → bitmap → IPC → texture) returned **stale frames**: pictures painted before the seek took effect. A frame token (a pixel row whose colour changes per seek) made it correct, but it rejected **75,817 stale paints for 420 good ones** and took **111 ms per capture** (49 s for the 10 s export). Rejected.
2. **GPU-layer transforms are not repainted.** GSAP uses `translate3d` by default, which puts the element on its own compositor layer. Moving it never triggers a repaint, so the HTML-in-canvas snapshot stays stuck. `gsap.config({ force3D: false })` fixes it. Any HTML that animates with 3D transforms or `will-change` needs the same care.
3. **The WebGL form `texElementImage2D` exists but rejects every argument order** in this build. The 2D form (`drawElementImage`) works, and uploading that 2D canvas to WebGL costs ~0.1 ms. Use the 2D form.

## Things to know about HTML-in-canvas

- It's **experimental** (the `CanvasDrawElement` blink feature, switched on with `--enable-blink-features=CanvasDrawElement`), and its markup changes between Chrome versions: `layoutsubtree` up to Chrome 155, `content="drawable"` plus `drawable` on each child from 157 (`@hyperframes/core`'s `htmlInCanvas.ts` handles both). Electron pins Chromium, so Rio meets each change only when it upgrades Electron, but it must test it then.
- HyperFrames uses the same API as its default fast capture, **only on macOS and Windows with a hardware GPU**, with screenshot capture as the fallback. Rio needs a fallback for Linux and software-GPU machines.
- The flow per HTML clip: set the clip's state (variables or GSAP seek) → `canvas.requestPaint()` → wait for the canvas `paint` event → `drawElementImage(iframe, 0, 0)` → upload the canvas as a texture.

## Not covered

Video clips (WebCodecs decode), audio, real-time playback (only offline export was timed, but 13 ms/frame is under the 33 ms budget for 30 fps), 4K, many simultaneous HTML clips, a fallback renderer, and Windows/Linux.
