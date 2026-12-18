# 0032. Agents can edit the active workspace through shared file tools

- Status: Accepted
- Date: 2026-12-18

## Context

Timeline operations are convenient for precise edits. Rewriting a scene, authoring a module or editing narration is often easier as text. Users can keep their preferred agent and model for both workflows.

## Decision

All three in-app harnesses expose `list_files`, `search_files`, `read_file`, `edit_file`, `write_file`, `apply_file_changes` and `undo_file_changes`. These call Rio host commands through the same gateway as the rest of chat. pi disables its built-in coding tools. Claude Code and Codex keep their existing native tool restrictions.

Rio reads workspace-relative UTF-8 text files up to 256,000 bytes. Generated schemas are readable. Hidden files, symlinks, dependencies and renders are excluded. A read returns a version and up to 16,000 characters. A write requires that version or `new` for creation. An edit replaces one unique literal string.

Rio stages up to 20 files per batch. The host computes a unified diff from disk and supplies the review text to the command router. Approval covers the whole batch. Applying a proposal runs on the same queue as timeline edits. The host rechecks each file before replacing it, rolls back earlier writes on failure, reloads the workspace and reports diagnostics. Workspace trust still controls module execution. The agent can use `rio.look` to inspect the result.

## Consequences

The last 20 batches can be undone with review across chats in the same open workspace. Reopening the workspace clears this history and any pending plans. Timeline undo still works independently. Changes since the batch can prevent undo. Multi-file rollback is best effort and cannot guarantee recovery after a process crash. Invalid JSON is rejected before review. Semantic errors are reported after application so the agent can propose corrections.
