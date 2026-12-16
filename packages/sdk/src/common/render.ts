/** What a render job writes: a video file, or pictures handed back to the caller. */
export type RenderOutput =
  | {
      kind: "video";
      /** Absolute path of the MP4 to write. */
      path: string;
      /** Seconds; the whole timeline by default. */
      from?: number;
      to?: number;
    }
  | {
      kind: "frames";
      /** Seconds. */
      times: number[];
      /** Scales each picture down to at most this width. */
      maxWidth?: number;
    };

export type RenderRequest = {
  /** The project to draw, in the shape the render page reads (Rio's `RenderProject`). */
  project: unknown;
  output: RenderOutput;
};

export type RenderedFrame = { time: number; png: Uint8Array };

export type RenderResult = {
  frames: number;
  ms: number;
  /** The video's codec, e.g. "avc". */
  codec?: string;
  pictures?: RenderedFrame[];
  /** Modules and assets that could not be drawn, once each. */
  warnings: string[];
};

export type RenderOptions = {
  /** Called with the share of frames done, 0 to 1. */
  onProgress?: (done: number) => void;
  signal?: AbortSignal;
};
