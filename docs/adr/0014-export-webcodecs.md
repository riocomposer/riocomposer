# 0014. Export via WebCodecs and Mediabunny, with an ffmpeg fallback

- Status: Accepted
- Date: 2026-12-15

## Context
Export must produce MP4 from the same compositor as preview (ADR 0008).

## Decision
Export draws every frame, encodes with WebCodecs `VideoEncoder`/`AudioEncoder` and muxes with Mediabunny in a hidden window. ffmpeg (in the host) is the fallback for codecs or containers WebCodecs can't produce.

## Alternatives considered
- ffmpeg only: piping raw frames out of the renderer is slower and adds a binary dependency for every export.

## Consequences
The spike verifies that an exported frame at t matches the preview at t.
