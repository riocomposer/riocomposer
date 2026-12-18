# Rio roadmap

The one place to see where Rio is going and how far it has come. Update it when a milestone starts, finishes or changes.

- **Why and how:** [architecture design](superpowers/specs/2026-12-15-rio-architecture-design.md) and [ADRs](adr/README.md).
- **Each milestone** gets its own design (`docs/superpowers/specs/`) and plan (`docs/superpowers/plans/`) when it starts, and ADRs for any decision it makes.
- **Each milestone ends with a HyperFrames comparison** ([how](benchmarks/README.md)). A milestone is not done until its comparison is written in `docs/benchmarks/`. If Rio falls behind on something the milestone targets, the next step is fixing that, not the next milestone.

Status: ✅ done · 🔨 in progress · ⏳ next · ○ later

| # | Milestone | Status | What it delivers | HyperFrames comparison at the end |
|---|---|---|---|---|
| M0 | Direction | ✅ 2026-12-16 | Architecture design, ADRs 0001–0020, compositor spike | [Baseline](benchmarks/2026-12-15-m0-baseline.md): render speed and determinism of the spike vs `hyperframes render` |
| M1 | Foundations | ✅ 2026-12-16 (awaiting review) | Open a workspace; versioned `*.rio.json` format + schema (0020); marker syntax in `script.md` and anchors (0017); `packages/timeline` (`evaluate`, undoable operations); operations as commands; module contract + loading + trust; headless engine with `rio check` and `rio timeline` (0019) | [M1 comparison](benchmarks/2026-12-16-m1-foundations.md): B1 as a Rio file; E1–E4 through operations; E9 early |
| M2 | Editor | ✅ built 2026-12-16, comparison postponed | Viewport (compositor) with the layer cache (0018), timeline, inspector; built-in text, image, shape; HTML clips (0016) and their fallback; a few transitions; adjustment clips (an effect on a track filters every track below it) and clips coloured by kind; `rio render` / `rio snapshot` and the agent's look-at-frame tool (0019) | **B1 + B2 (no narration) made in both**; full edit test E1–E8; render speed; preview fps |
| M3 | Steps and narration | ○ | Extension contribution points (0021); steps with the lock and staleness (0022), voice and align as the first two; narration track and `from` inputs, subtitles (0023); audio playback; export with audio | B2 with narration; **E9 (rewrite a line: does everything after it follow?)**; voice cost |
| M4 | Agent workflow | ○ | Workspace skills; storyboard view + Approve; "draft an explainer from `script.md`" | **Same brief to Framey and to Rio's agent**: first-draft quality, time, number of corrections |
| M5 | Video and effects | ○ | Video clips (WebCodecs, exact frames); transition and effect library; reusable workspace modules; import HyperFrames pages with their GSAP tweens turned into editable Rio keyframes | B3 with footage; E10–E12 (effects on any layer, fix-once reuse) |
| M6 | Generation | ○ | Image/video/music steps and providers with your own keys, local fallbacks (reusing M3's steps and lock) | **Proving milestone:** B3 complete in both; provider freedom; cost per video |
| M7 | Characters | ○ | Characters, lip-sync, drawn instructions for the agent | B4 (a character scene) in both |

## Right now

- **M1 Foundations** is done. **M2 Editor** is built ([design](superpowers/specs/2026-12-16-m2-editor-design.md), [plan](superpowers/plans/2026-12-16-m2-editor.md)): viewport, editable timeline, inspector, cues and `follow` (ADR 0024), the VS Code layout (0025) and rendering (0026: `rio render`/`rio snapshot`, Export, the agent's `rio_look`) work. Adjustment clips, transitions in the Inspector and clips coloured by kind are in (0027). HTML clips are in ([design](superpowers/specs/2026-12-16-m2-html-clips-design.md), ADR 0028, proposed): `.html` pages in `modules/` drawn with HTML-in-canvas in a host page on the file protocol, unchanged HyperFrames pages included, with a serializing fallback. Every feature has a demo in the examples repository (`../riocomposer-examples`).
- **Claude Code can use the app** (ADR 0029, 2026-12-18): the rio-dev MCP server and `@riocomposer/testing` drive the running app through the debugging port (clicks, drags, keys, the accessibility tree, screenshots, a fake model for the agent). The demos carry `scenario.json` files, and `npm run e2e` replays them. html-clips, keyframes, adjustment-clips and anchors-and-markers have one. The other demos should get one when they are next touched.
- **One command router** (ADR 0030, 2026-12-18): every command is one `defineCommand` with Zod args, and one router in main runs it for the palette, keys, the in-app agent, MCP clients and rio-dev, enforcing approval for every agent there. Rio's data commands moved to its host half. Rio serves MCP (`mcp.enabled`), and `rio mcp` connects Claude Code to it. **Next:** run host commands headless, so `rio check`, `rio timeline` and the rest of the CLI become adapters over the same router.
- **Agent backends** (ADR 0031, 2026-12-18): the chat runs on pi, Claude Code (Claude Agent SDK, your Claude Code login or an API key) or Codex, chosen by `agent.backend`; the chat UI is the same for all three and imports none of them. pi takes any model, OpenRouter included, and connects providers from the model picker. Every backend gets Rio's tools only, and approval stays in the router.
- **The M2 comparison is postponed** (2026-12-16): the user will run it later, so we moved on to M3. It is still owed; when it is written, M2 is done, and anything it shows Rio behind on comes back as work.
- **Next: M3 Steps and narration.**
- Decided on 2026-12-16 (ADRs 0021–0024): Rio's features come from extensions; slow or paid work runs as steps recorded in a lock; expensive outputs stay raw and markers and cues are derived live; markers carry cues that clips follow.
- The HTML-clip fallback owed from M0 (ADR 0016) exists (ADR 0028; `RIO_HTML_CAPTURE=fallback` forces it) but has only run on macOS: it still needs a run on Linux and a software GPU before Rio ships there.
- M1's reference case for markers: a voice-over says "Brazil", and a world map focuses on Brazil at that word; rewriting the line must keep them in sync (ADR 0017, edit test E9).
