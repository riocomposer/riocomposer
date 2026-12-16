# 0021. Rio's features come from extensions, its own included

- Status: Accepted
- Date: 2026-12-16

## Context
Rio should grow like VS Code: what it can do comes from extensions, and the ones it ships are built-in extensions using the same contract as anyone else's. The workbench already works this way (`builtin-extensions/`), but Rio's own pieces (modules, narration, generation, providers) were planned as fixed parts of the app.

## Decision
An extension contributes to Rio through named contribution points:
- **modules** (ADR 0004): what clips draw;
- **steps** (ADR 0022): one-time work that produces files, such as voicing a script or aligning words;
- **providers** (ADR 0013): the services a step can call (ElevenLabs, Whisper, Runway, a local model);
- **commands**, so people and the agent can drive it;
- **skills**: what the agent should know to use it.

Rio's own features are built-in extensions on this contract: the built-in modules, Transcription (an `align` step), Voice (a `voice` step), and so on. Replacing one means installing another extension, never changing Rio.

## Alternatives considered
- Narration, generation and providers as fixed app features: quicker at first, but every new provider or technique would need a Rio release, and third parties could not add any.

## Consequences
Contribution points must be designed as public contracts, with the same care as file formats. A workspace module (ADR 0011) is the smallest extension: one module, no manifest.
