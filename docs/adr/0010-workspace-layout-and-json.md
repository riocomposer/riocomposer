# 0010. Workspace layout and JSON project files

- Status: Proposed
- Date: 2026-12-15

## Context
A workspace holds many projects plus shared modules, assets and skills.

## Decision
```
my-workspace/
  rio.workspace.json   modules/   assets/   skills/
  projects/<name>/
    project.rio.json  script.md  STORYBOARD.md
    timelines/*.rio.json  modules/  assets/  assets/generated/ + generated.lock.json
```
Project files are JSON with a generated JSON Schema (the `settingsSchema.ts` pattern), so Monaco autocompletes and validates them. A clip's `module` can name another timeline (a nested composition). `~/.riocomposer` stays app configuration.

## Alternatives considered
- YAML: friendlier to type, but Rio's editor tooling is JSON.
- HTML: see ADR 0004.

## Consequences
Shared modules live once per workspace; project modules can shadow them.
