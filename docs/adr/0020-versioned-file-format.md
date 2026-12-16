# 0020. Project files carry a format version and are upgraded automatically

- Status: Accepted
- Date: 2026-12-16

## Context
Rio's files are its users' work. The format will change as Rio grows.

## Decision
Every Rio file (`rio.workspace.json`, `project.rio.json`, `*.rio.json`) carries `"format": <n>`. Rio keeps an upgrade step for each version change, applies them on open, and writes the file back only after the user saves or edits it. A file newer than the running Rio opens read-only with a clear message.

## Alternatives considered
- Add versioning later: by then there are unversioned files to guess about.

## Consequences
Each format change ships with its upgrade step and a test on a fixture of the previous version.
