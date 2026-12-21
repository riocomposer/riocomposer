# 0034. Typed settings and state for users and workspaces

- Status: Accepted
- Date: 2026-12-20

## Context

When Rio reopens a workspace it remembers the folder but selects the first
project. The host stores recent folders through extension storage, the
timeline stores its column width in browser local storage, and the Settings
editor describes preferences separately from their TypeScript types and
defaults. A team should be able to share workspace defaults without sharing
a colour scheme or changing which project opens for a teammate.

## Decision

Settings express deliberate preferences. State records where a person left
off. Deleting state must leave preferences and project content intact.
Storage handles persistence underneath both typed APIs.

| File | Contents | Shared through Git |
|---|---|---|
| `~/.riocomposer/settings.json` | User preferences across workspaces, including theme and keybindings | No |
| `~/.riocomposer/state.json` | Last workspace and recent folders | No |
| `.riocomposer/settings.json` | Team defaults for this workspace | Yes |
| `.riocomposer/settings.local.json` | Personal overrides for this workspace | No |
| `.riocomposer/state.local.json` | Selected project, open files and timeline view state | No |

The last three paths are relative to the workspace root. Commit a
`.riocomposer/.gitignore` containing `*.local.json` when creating that
directory. Preserve existing ignore rules. Honour `RIOCOMPOSER_HOME` for
application files. Keep workspace structure in `rio.workspace.json`
([ADR 0010](0010-workspace-layout-and-json.md)).

### Define each key once

Declare each setting with a Zod schema, default, description and allowed
scopes. Derive TypeScript types, runtime validation, per-file JSON Schema
and Settings editor metadata from those definitions. Retain autocomplete
for installed themes, commands and models. Reject out-of-scope writes and
diagnose invalid entries on disk without applying them. Theme and
keybindings are user-only, even if a repository supplies values for them.

Resolve each permitted key from lowest to highest priority:

1. Built-in default
2. User settings
3. Shared workspace settings
4. Personal workspace overrides

Expose typed reads, change subscriptions and inspection of the contributing
values and their sources. Writes target one permitted scope and persist only
its explicit values. Removing an override reveals the inherited value.

Define separate application and workspace state schemas with the same
validation and type inference. State has one owner per key and no inheritance.
The host manages files and exposes typed access through the SDK. Keep generic
extension storage for private extension data. Keep trust decisions and
credentials exclusively in protected application storage. A workspace can
never grant itself trust.

### Restore the selected project

After discovering projects, prefer a valid explicitly opened project, then
the remembered project if it still exists, then the first available project.
An empty workspace has no selection. Store the project name relative to its
workspace on selection changes, including explicit opens. Reconcile stale
names after deletion or rename. Switching workspaces must never carry a
selection or pending write into another workspace.

Persist changes during use. Coalesce frequent updates such as resizing and
flush pending writes on close. For read-only workspaces, store personal
data under the application home keyed by canonical workspace root.

## Alternatives considered

- A single shared settings file would put personal choices into version control.
- A local settings overlay alone would mix deliberate overrides with frequent
  editor writes and make it hard to reset session state independently.
- Ad hoc storage keys would leave callers responsible for validation and defaults.

## Consequences

Existing user settings remain valid. Migrate last and recent folders from
extension storage and seed missing timeline width from the legacy browser
value. Preserve the old data until the new writes succeed. Built-in features
use the typed APIs for subsequent reads and writes.

Local files follow a workspace moved on disk but are disposable on a fresh
clone. Ignore rules prevent routine commits, but anyone can supply a local
file. Validate it like any other workspace input and never store secrets there.
