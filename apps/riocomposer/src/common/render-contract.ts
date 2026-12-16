import type { RenderRequest, RenderResult } from "@riocomposer/sdk/host";

/** The hidden render window's channels to the main process. */
export const RENDER_CHANNELS = {
  job: "render:job",
  write: "render:write",
  progress: "render:progress",
  finish: "render:finish",
} as const;

export type RenderOutcome =
  | { ok: true; result: RenderResult }
  | { ok: false; error: string };

/** What the render page sees as `window.rioRender`. */
export type RenderBridge = {
  job(): Promise<RenderRequest>;
  /** Writes part of the video at a byte offset. */
  write(data: Uint8Array, position: number): Promise<void>;
  progress(done: number): void;
  finish(outcome: RenderOutcome): void;
};
