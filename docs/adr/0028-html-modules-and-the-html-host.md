# 0028. HTML modules are pages in `modules/`, drawn in a host page on the file protocol

- Status: Proposed
- Date: 2026-12-16
- Builds on: 0015, 0016 (which left the HTML backend's design and its fallback open)
- Evidence: [HTML clips design](../superpowers/specs/2026-12-16-m2-html-clips-design.md#what-the-probe-found)

## Context
ADR 0016 chose HTML-in-canvas for drawing HTML clips. It left open three things: what an HTML clip is on disk, how its page gets into a canvas inside the app (the viewport and the render page are served from Vite or `file://`, but project files are on the `riocomposer-file://` protocol), and which fallback runs where HTML-in-canvas can't. A probe in Electron 45.7 / Chrome 156 found the constraints:

- `drawElementImage` draws **nothing** for a cross-origin iframe, and leaves out cross-origin images and CSS backgrounds inside a same-origin one.
- A same-origin page served from the file protocol paints everything (images, CSS backgrounds, linked stylesheets, fonts). An `ImageBitmap` of that capture, posted to the app's page, uploads to WebGL.
- The capture canvas must be rendered **and drawn on screen**: `visibility: hidden` or off-screen positions stop paints, and a frame at `opacity: 0` or covered by other content gets about one paint per second. A 1×1, opaque iframe on top of the page works, with its one pixel kept transparent. A window covered by other windows stops it too, unless Chromium is told not to background occluded windows.
- Removing an iframe from the capture canvas in the same task as a paint **crashes the renderer**. One `setTimeout(0)` later is safe.

## Decision
- **An HTML module is an `.html` file in `modules/`** (workspace or project), or a folder with an `index.html` (its other files are its own assets, not modules). Its id is the path without `.html`, or the folder's name. It is a visual module drawn full-frame; Rio adds the transform params and places it like any layer.
- **It declares itself in an optional block:** `<script type="application/json" id="rio-module">{ "title", "description", "dynamic", "params": { <name>: <JSON Schema> } }</script>`. No block is fine: a HyperFrames page is a module with no params.
- **Rio drives the page each frame:** every param becomes a CSS variable `--<name>` on `:root`, plus `--rio-time` and `--rio-progress`; `[data-rio-text="<name>"]` gets the param as text; CSS animations are paused and moved to the clip's time; with scripts, every GSAP timeline in `window.__timelines` is moved there too (`force3D` off), `window.__rio` holds `{ params, time, progress }` and a `rio:frame` event fires.
- **Pages render inside a host page served by the file protocol** at `riocomposer-file://local/__rio/html-host.html`, in a 1×1 iframe, opaque and on top of the page, whose one pixel stays transparent. Clips are iframes of their real file URL inside it, so they are same-origin and paint fully. The host captures them and posts `ImageBitmap`s back; the compositor uploads them as textures. Its iframes are removed one task after a paint.
- **Scripts in an HTML module run only in a trusted workspace** (ADR 0011). In an untrusted one the page still draws, sandboxed with no scripts: CSS variables, `data-rio-text` and CSS animations still work.
- **The fallback serializes the page:** where HTML-in-canvas is missing or fails, the host page copies the page's DOM with its computed styles inlined, its images, backgrounds and fonts as data URLs and its canvases as pictures, into an SVG `foreignObject`, then draws it. `RIO_HTML_CAPTURE=fallback` forces it, so it can be tested on any machine.
- `rio check` warns about 3D transforms and `will-change` (not repainted, ADR 0016) and about network URLs (renders that need the network are not reproducible).

## Alternatives considered
- **`srcdoc` iframes in the app's own page:** same-origin with the page, but project images and backgrounds are cross-origin and are left out. Rewriting every URL in pages, stylesheets and scripts to blob URLs is fragile. Also, a page's scripts could reach the app's page and its host bridge.
- **Serving the app's pages from the file protocol:** would make everything one origin, but changes how the workbench loads in dev and production, for one feature.
- **A TS module that points at an HTML file:** typed params, but two files per clip, and a HyperFrames page could not be dropped in as is.
- **Fallback with offscreen windows or screenshots:** rejected by ADR 0016's spike (stale frames, 111 ms per capture).

## Consequences
- Adding a HyperFrames page to a project is copying it into `modules/`. What it fetches from the network (GSAP from a CDN) still needs the network.
- The app runs with `disable-backgrounding-occluded-windows`, and the workbench's page with `backgroundThrottling: false` (render windows already did), so the viewport keeps drawing HTML clips when the window is covered.
- With scripts, a trusted page runs with the file protocol's origin and can read any file the protocol serves. This is the same trust as module code, but a wider reach than a sandbox would give.
- The fallback does not draw what cannot be serialized: `::before`/`::after` motion, WebGL canvases that don't preserve their drawing buffer, video, cross-document content. It is correct for text, layout, SVG and CSS, which is what explainers are made of.
- A future Electron upgrade must re-run the HTML-clip test (`html-host` in the compositor tests and the B2 snapshot), and remove the deferred-removal workaround when Chromium fixes the crash.
