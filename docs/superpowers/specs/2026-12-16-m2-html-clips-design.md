# M2: HTML clips (design)

Part of [M2 Editor](2026-12-16-m2-editor-design.md), the step it left for later. Decisions: [ADR 0016](../../adr/0016-html-clips-via-html-in-canvas.md), [ADR 0028](../../adr/0028-html-modules-and-the-html-host.md).

- **Goal:** a clip can be an HTML page, drawn by Chromium, moved by Rio's params and time, in the viewport, in `rio render`/`rio snapshot`, in Export and in the agent's `rio_look`. An unchanged HyperFrames page works as a clip. A fallback draws HTML where HTML-in-canvas can't.
- **Non-goals:** audio and video inside pages; editing a page's own GSAP keyframes in Rio (M5's import does that); clips smaller than the frame (a page is full-frame, its own layout places things).

## What an HTML clip is

A file in `modules/`, like any module:

```html
<!-- modules/title-card.html -->
<script type="application/json" id="rio-module">
{
  "title": "Title card",
  "params": {
    "heading": { "type": "string", "default": "The cheapest material on Earth" },
    "accent": { "type": "string", "default": "#ffb020" },
    "lift": { "type": "number", "default": 0 }
  }
}
</script>
<style>
  .card { transform: translateY(calc(var(--lift) * -1px)); border-color: var(--accent); }
</style>
<div class="card"><h1 data-rio-text="heading"></h1></div>
```

A clip uses it as `"module": "title-card"`. Its params are keyframed, bound and cued like any other, the Inspector edits them, and `rio.modules` shows the agent their schema. `x`, `y`, `scale`, `rotation`, `opacity` are added by Rio and applied on the GPU.

What Rio sets in the page before each capture:

| In the page | From |
|---|---|
| `--<param>` on `:root` | each param (numbers as plain numbers, so `calc(var(--lift) * 1px)`) |
| `--rio-time`, `--rio-progress` | the clip's time in seconds, and 0→1 over the clip |
| text of `[data-rio-text="<param>"]` | that param |
| CSS animations and transitions | paused, moved to the clip's time |
| GSAP timelines in `window.__timelines` | moved to the clip's time (scripts only) |
| `window.__rio`, event `rio:frame` | `{ params, time, progress }` (scripts only) |

A page is **dynamic** (captured every frame) when it has scripts or CSS animations, or says `"dynamic": true`; otherwise it is captured again only when its params change, and the layer cache (ADR 0018) does the rest.

## How it is drawn

```mermaid
flowchart LR
  C[Compositor.render] -->|HTML layers whose key changed| H[HtmlHost]
  H -->|postMessage| P["host page<br/>riocomposer-file://local/__rio/html-host.html"]
  P --> F1[iframe: clip page] & F2[iframe: clip page]
  P -->|set state, requestPaint, drawElementImage| B[ImageBitmap]
  B -->|transfer| C
  C -->|texSubImage2D| T[layer texture → effects → place]
```

- `HtmlHost` (compositor package) owns a 1×1 iframe on the host page, opaque and on top of everything, whose one pixel the host keeps transparent and talks to it over a `MessageChannel`. Per frame it sends the HTML layers that need a new picture; the page loads each clip's iframe once (keyed by clip and page version), sets its state, paints once for all of them, draws each and returns bitmaps.
- The host page is a string in the compositor package, served by the main process's file-protocol handler at a reserved path; so the clip pages it loads are same-origin with it.
- Iframes not used for 90 frames are removed, one task after a paint (the crash in ADR 0028).

## The fallback

Used when the page has no `drawElementImage`/`requestPaint`, when HTML-in-canvas fails once (then for the rest of the session), or when `RIO_HTML_CAPTURE=fallback`. The page's DOM is cloned with computed styles inlined, `<script>`s dropped, animations switched off (their current values are already inlined), images, CSS `url()`s and `@font-face` sources turned into data URLs, canvases into images, wrapped in an SVG `foreignObject`, decoded and drawn. Same host page, same messages.

## What the probe found

Throwaway probe (Electron 45.7 / Chrome 156, the app's own version), in this session:

| Check | Result |
|---|---|
| `srcdoc` iframe in the app's page, sandboxed without scripts | Draws; CSS variables and CSS-animation seeking work from the parent |
| Cross-origin iframe (file protocol) in the app's page | Draws **nothing** |
| Images / CSS backgrounds from the file protocol inside a same-origin `srcdoc` | Left out (`<img crossorigin>` + CORS works; CSS backgrounds don't) |
| Host page on the file protocol, clip iframe same-origin with it | Images, CSS backgrounds, linked stylesheet, CSS variables all drawn; the posted `ImageBitmap` uploads to WebGL |
| Host iframe 1×1 | Works (~8 ms per capture). Off-screen: "No cached paint record". `visibility: hidden`: no paint |
| In the app: host iframe at `opacity: 0`, or covered by the workbench | Paints settle at **one per second** after the first second (the probe ran under a second, so it missed this). Chromium throttles frames whose output is not drawn on screen. At opacity 1, on top, a whole playback stays at 1–16 ms per capture |
| In the app, with its window covered by other windows | The page is `hidden` and Chromium stops painting the host (paints time out); the workbench now sets `backgroundThrottling: false`, as render windows already did |
| Removing a capture-canvas child right after a paint | **Renderer crash** (exit 5). After `setTimeout(0)` or two rAFs: fine |
| SVG `foreignObject` fallback with inlined image | Draws; uploads to WebGL (not tainted) |

## Agent

Nothing new to call: the agent writes `modules/<name>.html` with file edits, adds clips with `timeline.addClip`, reads params with `rio.modules`, checks with `rio.check` and looks with `rio_look`. `AGENTS.md` (written by `rio new`) explains HTML modules.

## Calls I made (for review)

HTML modules are `.html` files (or folders with `index.html`) in `modules/`, with an optional JSON block for title and params, not a TS wrapper; params reach the page as CSS variables and `data-rio-text`; pages are full-frame; pages draw in a host page on the file protocol (not `srcdoc` in the app's page); scripts run only in trusted workspaces, but pages draw without them in untrusted ones; dynamic is guessed from scripts and animations; the fallback is DOM serialization into SVG, forced with `RIO_HTML_CAPTURE=fallback`; `rio check` warns about 3D transforms, `will-change` and network URLs.
