# Architecture Decision Records

One file per decision, numbered, never rewritten. A changed decision gets a new ADR, and the old one is marked `Superseded by NNNN`. **Accepted** = decided or approved by the user; **Proposed** = the agent's call, waiting for the user's OK. The full design is in [`docs/superpowers/specs/2026-12-15-rio-architecture-design.md`](../superpowers/specs/2026-12-15-rio-architecture-design.md).

| # | Decision | Status |
|---|---|---|
| [0001](0001-record-architecture-decisions.md) | Record architecture decisions as ADRs | Accepted |
| [0002](0002-explainer-videos-first.md) | Explainer and talk videos are the first target | Accepted |
| [0003](0003-modularity-only-where-needed.md) | Modularity only where it solves a real problem | Accepted |
| [0004](0004-timeline-document-is-the-truth.md) | The timeline document is the source of truth; modules are code | Accepted |
| [0005](0005-one-edit-path-for-user-and-agent.md) | User and agent edit through the same operations | Accepted |
| [0006](0006-parameter-values-and-modulation.md) | Parameters are value, keyframes or binding | Accepted (amended by 0024) |
| [0007](0007-narration-anchored-time.md) | Time is seconds or an anchor; narration drives timing | Accepted (amended by 0017) |
| [0008](0008-own-webgl2-compositor.md) | Rio’s own WebGL2 compositor, the same for preview and export | Accepted (amended by 0015) |
| [0009](0009-shader-modules.md) | How shaders are supported | Accepted |
| [0010](0010-workspace-layout-and-json.md) | Workspace layout and JSON project files | Accepted |
| [0011](0011-module-loading-and-trust.md) | Workspace modules are bundled with esbuild and gated by trust | Accepted |
| [0012](0012-generated-assets-locked.md) | Generated assets are content-hashed and locked | Accepted (amended by 0022) |
| [0013](0013-bring-your-own-providers.md) | Bring-your-own providers | Accepted |
| [0014](0014-export-webcodecs.md) | Export via WebCodecs and Mediabunny, with an ffmpeg fallback | Accepted |
| [0015](0015-every-clip-renders-to-a-texture.md) | Every clip renders to a texture; HTML is a first-class backend | Accepted |
| [0016](0016-html-clips-via-html-in-canvas.md) | HTML clips render in-process with HTML-in-canvas | Accepted |
| [0017](0017-markers-live-in-the-script.md) | Markers live in the script text, next to their word | Accepted |
| [0018](0018-layer-cache-from-determinism.md) | The compositor caches layers, keyed by their evaluated inputs | Accepted |
| [0019](0019-headless-engine-and-cli.md) | A headless engine and CLI, so any agent can work on Rio projects | Accepted |
| [0020](0020-versioned-file-format.md) | Project files carry a format version and are upgraded automatically | Accepted |
| [0021](0021-extensions-contribute-to-rio.md) | Rio's features come from extensions, its own included | Accepted |
| [0022](0022-steps-one-time-locked-work.md) | Steps: one-time work that produces files, recorded in a lock | Accepted |
| [0023](0023-expensive-outputs-stay-raw.md) | Expensive outputs stay raw; everything else is derived live | Accepted |
| [0024](0024-cues-and-follow.md) | Markers can carry cues; a clip follows them, and its module moves between them | Accepted |
| [0025](0025-vscode-layout.md) | The window is laid out like VS Code: four parts of tabs | Accepted |
| [0026](0026-render-in-hidden-windows.md) | Rendering runs in hidden windows of the app, for the CLI, export and the agent | Accepted |
| [0027](0027-adjustment-clips.md) | An effect module used as a clip is an adjustment clip | Accepted |
| [0028](0028-html-modules-and-the-html-host.md) | HTML modules are pages in `modules/`, drawn in a host page on the file protocol | Proposed |
| [0029](0029-claude-code-drives-the-app.md) | Claude Code drives the running app like a person, through the debugging port | Proposed |
| [0030](0030-one-command-router.md) | One command definition, one router in the main process, every surface an adapter | Proposed |
| [0031](0031-agent-backends.md) | The chat runs on one of three agent backends; the UI knows none of them | Proposed |
| [0032](0032-workspace-file-tools.md) | Agents can edit the active workspace through shared file tools | Accepted |
| [0033](0033-compositions-and-beats.md) | Compositions are modules built in the editor; beats let the placing clip say when | Proposed |
| [0034](0034-settings-and-state.md) | Typed settings and state for users and workspaces | Accepted |
