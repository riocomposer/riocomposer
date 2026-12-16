# 0013. Bring-your-own providers

- Status: Accepted
- Date: 2026-12-15

## Context
Rio has no subscription. Users bring the Claude Code SDK or API keys for LLMs, TTS, image/video generation and lip-sync.

## Decision
A provider registry in the host with kinds `llm` (pi, already present), `tts`, `image`, `video` and `lipsync`. Keys are `$ENV_NAME` references, never values, as `agent.endpoint` does today. Which providers ship first is decided per sub-project.

## Alternatives considered
- One aggregator API: simpler setup, but locks users to a middleman.

## Consequences
Each provider kind has one interface, so adding a provider means adding one adapter.
