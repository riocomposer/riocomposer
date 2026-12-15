# 0004. The timeline document is the source of truth; modules are code

- Status: Accepted
- Date: 2026-12-15

## Context
The user polishes by dragging in the editor and by asking the agent; both must edit the same files without fighting. Three foundations were compared.

## Decision
**Approach C.** A project is a schema-validated timeline document (tracks, clips, parameters, anchors) stored as text. Code is reserved for modules (`defineModule` in the workspace). Rio draws frames with its own GPU compositor (ADR 0008).

## Alternatives considered
- **A. HTML is the video (HyperFrames):** LLM-native and quick to start, but canvas edits are hard to write back into hand-written HTML, `<video>` can't reliably land on an exact frame, and shaders need DOM-to-image capture.
- **B. Code is the video (Ghostlight / Motion Canvas):** strong typed modules, but the timeline is derived from code, so drags in the editor can't be saved back.

## Consequences
Drag-to-edit, agent edits and git all work on the same files. The cost is building a compositor and an exporter ourselves.
