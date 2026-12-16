# 0009. How shaders are supported

- Status: Accepted
- Date: 2026-12-15

## Context
The user wants shaders but didn't know how they fit.

## Decision
A shader is a module with the `shader` backend: a GLSL fragment shader whose parameters become uniforms, so they can be keyframed or bound (ADR 0006). By the number of input textures:
- **transition:** 2 inputs (outgoing, incoming) plus `progress`;
- **effect:** 1 input;
- **generator:** 0 inputs.

Users write their own in the workspace and reuse them across projects.

## Alternatives considered
- HyperFrames' approach, capturing DOM scenes into textures: only transitions, and capture is slow.

## Consequences
The compositor owns the WebGL context, texture inputs and the uniform mapping; shader modules contain only GLSL and a parameter schema.
