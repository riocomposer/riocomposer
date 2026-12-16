# Architecture Decision Records

One file per decision, numbered, never rewritten. A changed decision gets a new ADR, and the old one is marked `Superseded by NNNN`. **Accepted** = decided or approved by the user; **Proposed** = the agent's call, waiting for the user's OK. The full design is in [`docs/superpowers/specs/2026-12-15-rio-architecture-design.md`](../superpowers/specs/2026-12-15-rio-architecture-design.md).

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions as ADRs | Accepted |
| [0002](0002-explainer-videos-first.md) | Explainer and talk videos are the first target | Accepted |
| [0003](0003-modularity-only-where-needed.md) | Modularity only where it solves a real problem | Accepted |
| [0004](0004-timeline-document-is-the-truth.md) | The timeline document is the source of truth; modules are code | Accepted |
| [0005](0005-one-edit-path-for-user-and-agent.md) | User and agent edit through the same operations | Accepted |
| [0006](0006-parameter-values-and-modulation.md) | Parameters are value, keyframes or binding | Accepted |
| [0007](0007-narration-anchored-time.md) | Time is seconds or an anchor; narration drives timing | Accepted |
| [0008](0008-own-webgl2-compositor.md) | Rio’s own WebGL2 compositor, the same for preview and export | Accepted (amended by 0015) |
| [0009](0009-shader-modules.md) | How shaders are supported | Accepted |
| [0010](0010-workspace-layout-and-json.md) | Workspace layout and JSON project files | Accepted |
| [0011](0011-module-loading-and-trust.md) | Workspace modules are bundled with esbuild and gated by trust | Accepted |
| [0012](0012-generated-assets-locked.md) | Generated assets are content-hashed and locked | Accepted |
| [0013](0013-bring-your-own-providers.md) | Bring-your-own providers | Accepted |
| [0014](0014-export-webcodecs.md) | Export via WebCodecs and Mediabunny, with an ffmpeg fallback | Accepted |
| [0015](0015-every-clip-renders-to-a-texture.md) | Every clip renders to a texture; HTML is a first-class backend | Accepted |
| [0016](0016-html-clips-via-html-in-canvas.md) | HTML clips render in-process with HTML-in-canvas | Accepted |
