# M3: Steps and narration — design

Date: 2026-12-16 · Milestone M3 ([roadmap](../../ROADMAP.md)) · Builds on ADRs 0012, 0013, 0017, 0021, 0022, 0023

## Intent

Rio needs to make expensive things: a voice-over now, then images, music and video (M6). They share one shape: slow, often paid, not fully repeatable, and worth keeping once made. M3 builds that shape once, as **steps** run by **providers**, and ships narration as its first use: voice a script, align its words, play it in the preview, show subtitles, export with sound.

The user decided:

- Generation is one architecture for every kind of asset; audio and video differ only in the provider kind.
- Providers are configured in Settings. **Keys are never written there**: a provider's `apiKey` is `"$ENV_NAME"` or `"keychain"` (entered once in a masked dialog, kept encrypted by the OS keychain).
- Local alternatives are **local servers that speak OpenAI's API** (Kokoro-FastAPI for voices, Speaches/faster-whisper for transcription, later ComfyUI-style servers). One adapter serves OpenAI's cloud and these servers; only the URL differs. Rio does not download or run models itself (that can come later as one more provider).
- The step engine lives in `packages/engine` (Node), shared by the app, the CLI and the agent (approach A below).
- First providers: ElevenLabs and OpenAI-compatible. A person's own recording can be aligned too.

## Goals

1. A step engine: declare steps in a project, run one, record it in `generated.lock.json`, know which are fresh, stale or never run, and never rerun by itself.
2. Providers in Settings with key references, autocompleted and validated like every other setting, and a check that a provider is reachable.
3. Two steps: `voice` (script → audio, plus word times when the provider gives them) and `align` (audio → word times).
4. A narration track on the timeline: its audio plays in the preview in sync with the playhead, its waveform and words show on the timeline, and markers in the script land on the spoken words (ADR 0017 already joins them).
5. A built-in `subtitles` module that reads the words through a `from` input.
6. Export, `rio render` and the agent's renders include the narration audio.
7. Everything is a command the agent can run; running a step asks the user first.
8. A demo project for each feature in `../riocomposer-examples`.

## Non-goals

- Rio downloading or running models (a managed local server is a later provider).
- Image, video and music generation (M6), and video or general audio clips (M5). The audio mixer takes a list of sources so they can join later.
- Editing audio (trimming, fades, ducking) beyond a volume on the narration track.
- Cost accounting beyond showing what a run will send (characters, provider, model) before it runs.

## Anti-goals

- A step that runs without the user's yes, or a render that calls a provider (ADR 0012).
- A key value in `settings.json`, in the lock, in logs, in the renderer, or in anything the model sees.
- A rewrite of the script that silently desynchronises picture and voice: the narration must show as stale.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Step engine in `packages/engine`; the app's `rio` host half wraps it in commands with approval; extensions register steps and providers into its registry | One implementation for app, CLI and agent; testable in Node without Electron |
| B | Steps only inside the Electron app, as extension contributions | Closest to ADR 0021's wording, but the CLI would need Electron for everything and the logic would drift between app and CLI |
| C | A separate generation service with a job queue | Suits long video jobs, but a second process to supervise; far more than voice and alignment need. A queue can live inside A later if M6 needs one |

## Design

### Providers

Settings gain `providers`, a map from a name the user picks to a configuration:

```json
"providers": {
  "elevenlabs":   { "type": "elevenlabs", "apiKey": "keychain" },
  "openai":       { "type": "openai", "apiKey": "$OPENAI_API_KEY" },
  "kokoro":       { "type": "openai", "baseUrl": "http://localhost:8880/v1", "can": ["voice"] },
  "whisper":      { "type": "openai", "baseUrl": "http://localhost:8000/v1", "can": ["transcribe"] }
}
```

- `type` names an adapter. Adapters declare **capabilities**: `voice` (text → audio, optionally with timings) and `transcribe` (audio → timed words). M6 adds `image`, `video`, `music`. `can` narrows what a configured provider offers (a local Kokoro server cannot transcribe).
- `apiKey` is `"$NAME"` (read from the environment when the step runs) or `"keychain"` (read from the `SecretStore` under `provider:<name>`). The settings schema only accepts those two forms. The command `providers.setKey` asks for the key in the masked dialog (`secrets.prompt`); `providers.check` calls the provider's cheapest endpoint (list voices or models) and reports reachable/unauthorised/unreachable, with a hint for local servers ("start Kokoro-FastAPI on :8880").
- Adapters in M3:
  - `elevenlabs`: `voice` via text-to-speech *with timestamps* (audio plus character times, grouped into words). Voices listed through its API.
  - `openai`: `voice` via `/audio/speech` (no timings, so `align` follows) and `transcribe` via `/audio/transcriptions` with word timestamps. With `baseUrl` it is any OpenAI-compatible server.
- The adapter interface is one TypeScript type per capability in `packages/engine` (`VoiceProvider.speak(text, options) → { audio, mime, words? }`, `TranscribeProvider.transcribe(audio, options) → words`). The exact endpoints and response fields must be checked against each service's current docs while building.

### Steps

A project declares its steps in `project.rio.json`:

```json
"steps": {
  "voice": { "run": "voice", "provider": "elevenlabs", "with": { "voice": "Rachel", "model": "eleven_multilingual_v2" } },
  "align": { "run": "align", "provider": "whisper", "input": "narration/voice.mp3" }
},
"narration": { "audio": "narration/voice.mp3", "words": "narration/words.json" }
```

- `run` names a step kind from the registry (built in: `voice`, `align`); `provider` names a configured provider with the capability the kind needs; `with` is the kind's settings, validated by the kind's own schema (so `rio check`, Settings-style autocompletion in the project file and the agent all know them).
- A step kind declares its **inputs** (files, or derived values such as "the script's spoken text") and **outputs** (files). `voice` reads the spoken text of `script.md` and writes `narration.audio`, plus `narration.words` when the provider returns timings. `align` reads an audio file (the voice output, or the user's own recording) and the script, and writes `narration.words`.
- **The lock.** `generated.lock.json` in the project records, per step: kind, provider name and type, model, the `with` settings, a hash of each input, the outputs with their hashes, and when it ran. Never the key.
- **State.** A step is *never run* (no lock entry), *fresh* (input and settings hashes match the lock and the outputs still hash the same), *stale* (an input or a setting changed) or *edited* (an output changed on disk, e.g. a recording was replaced). Steps chain through files, so a stale `voice` makes `align` stale once it reruns. Computed by `stepStates(project)`, pure given the files.
- **Only spoken words count** (ADR 0023): the voice input is the script's spoken text (headings, `[stage directions]`, comments and marker tags removed), so adding or moving `{#brazil}` never makes the voice stale.
- **Running** writes outputs to temporary files and renames them when the step succeeds, then updates the lock; a failed run leaves the previous take and the lock as they were. Outputs keep stable paths (the project file and timeline never change per take); git keeps earlier takes. *(My call; it amends ADR 0012's content-hashed names, which would make every take a timeline edit. New ADR.)*
- **Never automatic.** Nothing reruns a stale step. The app shows stale steps; the user or the agent runs them.

### Running steps: commands, CLI, approval

- Commands in the `rio` built-in: `rio.steps` (hidden; each step's state, provider and what changed), `rio.runStep { step }` with `approval: "agent"` and a `describe` that says what will be sent ("Voice 1,240 characters with elevenlabs (eleven_multilingual_v2)"), `providers.list`, `providers.check`, `providers.setKey`.
- A **Steps** widget (left part, under the workspace) lists the project's steps with their state and a Run button; the status bar shows "narration stale" when it is.
- CLI: `rio steps [project]` prints the states; `rio run <step> [project]` runs one. `rio run` starts the app's Electron headless like `rio render` (ADR 0026), so `"keychain"` keys work; `$NAME` keys work anywhere.
- Rendering never runs a step; a render with stale narration says so but renders what is on disk.

### Narration on the timeline

- Timeline format 4 adds a track kind: `{ "id": "voice", "kind": "narration", "start": 0, "volume": 1 }`. It plays `narration.audio` from `start` and carries its words. At most one narration track. `start` shifts the audio and, with it, every marker time derived from the words.
- The timeline shows it as a waveform with the words placed on it.
- **`from` inputs.** A param can be `{ "from": "track:voice" }`: its value is that track's timed words (relative to the clip's start). M3 has one source (a narration track's words); the mechanism is general.
- **`subtitles` module** (built-in, visual): `words` (usually `{ "from": "track:voice" }`), `maxWords` per line, `size`, `color`, `background`, `highlight` (colour of the word being spoken), position via the usual transform. It shows the phrase containing the current word.

### Audio

- **Preview:** the viewport plays the narration through Web Audio, started from the playhead when playback starts and stopped on pause or seek; the playhead clock follows the audio's clock while it plays, so picture and voice cannot drift. Scrubbing is silent.
- **Export:** the render page decodes the narration, mixes it at the project's sample rate (a mixer that takes any list of sources, ready for M5's audio clips) and adds an AAC track through Mediabunny. `rio render` gets sound the same way.

### Project and workspace files

- Project format 2: `narration { audio, words }` replaces `words` (the upgrade moves `words` into `narration.words`) and `steps` is added. Timeline format 4: track `kind`. Both go through the existing format upgrades (ADR 0020).
- `rio new project` scaffolds a project with a `voice` step left unconfigured (no provider) and a narration track; `rio check` explains how to pick a provider.
- `AGENTS.md` gains the steps and narration lines.

## ADRs to write

- 0029 Providers in Settings, keys by reference or keychain, local servers through the OpenAI-compatible adapter.
- 0030 Steps in the engine: declared in the project, stable output paths, the lock and the four states (amends 0012 and 0022).
- 0031 Narration track, `from` inputs and audio in preview and export.

## Demos (in `../riocomposer-examples`)

`narration` (a voiced script, markers on spoken words, the waveform), `subtitles`, `steps-and-staleness` (edit the script and watch it go stale), `local-providers` (README on running Kokoro and Speaches). Their audio and lock are committed, so they play without any key.

## Open, to settle while building

- The exact provider endpoints and fields (checked against current docs).
- How many words `subtitles` shows by default (I'd start at 6) and its default look.
- Whether `align` also runs on ElevenLabs output to correct its timings (start: no).

## Calls I made

- Stable output paths instead of content-hashed names (amends ADR 0012).
- One narration track per project in M3.
- `rio run` always runs under Electron, so keychain keys work from the CLI.
- The voice step writes words itself when the provider returns timings, so ElevenLabs projects need no `align` step.
- The spoken text, not the raw script, is the voice step's input.
