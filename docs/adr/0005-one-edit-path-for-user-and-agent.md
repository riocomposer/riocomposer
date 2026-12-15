# 0005. User and agent edit through the same operations

- Status: Accepted
- Date: 2026-12-15

## Context
The agent could change a project through code (file edits) or through Rio's commands. The user doesn't want either forced if it feels unnatural.

## Decision
Every change to a timeline is a typed operation in `packages/timeline` (pure `applyOp(doc, op) → { doc, inverse }`). Each operation is registered as a command with an `args` schema; writes are `approval: "agent"` with `describe(args)`. Editor drags, the palette and the agent's `riocomposer_run_command` all run the same commands.

The agent may also edit project files directly. A file watcher validates the new content, replaces the document and records an undo entry; an invalid file shows its errors and the last good state is kept.

## Alternatives considered
- Commands only: blocks the agent's strongest skill, editing text.
- File edits only: no approvals, no per-op undo, and the editor would have to diff everything.

## Consequences
Undo and approval behave the same whoever made the change. Every new editor gesture needs an operation first.
