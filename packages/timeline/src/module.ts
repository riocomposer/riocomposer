import { z } from "zod";
import type { CueState } from "./evaluate";

export const MODULE_KINDS = [
  "visual",
  "transition",
  "effect",
  "audio",
  "generator",
] as const;
export type ModuleKind = (typeof MODULE_KINDS)[number];

/** The parts of a 2D canvas context a module draws with (a real `CanvasRenderingContext2D` fits). */
export type Canvas2D = {
  fillStyle: unknown;
  strokeStyle: unknown;
  lineWidth: number;
  font: string;
  textAlign: string;
  textBaseline: string;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  roundRect(x: number, y: number, w: number, h: number, radius?: number): void;
  fill(): void;
  stroke(): void;
  clip(): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): {
    width: number;
    actualBoundingBoxAscent: number;
    actualBoundingBoxDescent: number;
  };
  drawImage(
    image: never,
    dx: number,
    dy: number,
    dw?: number,
    dh?: number,
  ): void;
};

/** A loaded picture, as `drawImage` takes it. */
export type ImageLike = { width: number; height: number };

export type DrawContext<P = Record<string, unknown>> = {
  ctx: Canvas2D;
  /** The video's size; the layer's canvas is this big. */
  width: number;
  height: number;
  params: P;
  /** Seconds since the clip started. */
  time: number;
  progress: number;
  duration: number;
  /** A picture from the project's or workspace's assets, loaded before drawing; undefined if missing. */
  image(src: string): ImageLike | undefined;
  /**
   * For each param that follows cues (ADR 0024), the move it is making. A
   * module that can move between values itself (a camera flying from one
   * country to another) reads this; `params` holds Rio's own blend.
   */
  cues: Record<string, CueState>;
};

export type Size = { width: number; height: number };

export type HtmlPage = {
  /** Where the page is: its URL where it is drawn, its file where it is only checked. */
  page: string;
  /** Whether its scripts may run (the workspace is trusted). */
  scripts: boolean;
};

/**
 * What a module file exports by default. A visual module draws with `draw`;
 * effects, transitions and generators may instead be a `shader`.
 */
export type ModuleDefinition<P extends z.ZodObject = z.ZodObject> = {
  kind: ModuleKind;
  title: string;
  description?: string;
  /** The clip's params; their JSON Schema drives validation, the inspector and the agent. */
  params: P;
  /**
   * Draws the content with its top-left at (0, 0) and returns its size, around
   * whose centre `rotation` and `scale` apply. The transform params (x, y,
   * scale, rotation, opacity) are applied by the compositor, not here.
   */
  draw?: (dc: DrawContext<z.output<P>>) => Size | undefined;
  /**
   * A GLSL ES 3.0 fragment body. Inputs: `uv`, `u0` (and `u1` for a
   * transition), `uProgress`, `uTime`, `uResolution`, and each number param as
   * `u<Name>` (a colour param as `vec4`). Write the result to `o`.
   */
  shader?: string;
  /** An HTML page drawn by Chromium as the clip's full-frame picture (ADRs 0016, 0028). */
  html?: HtmlPage;
  /** The picture changes with time even when the params do not (so it is redrawn every frame). */
  dynamic?: boolean;
  /** Paths of the assets it uses, from its params, so they are loaded before drawing. */
  assets?: (params: z.output<P>) => string[];
};

export const defineModule = <P extends z.ZodObject>(
  definition: ModuleDefinition<P>,
): ModuleDefinition<P> => definition;

/** The params the compositor applies when it places a visual layer. Spread them into a module's params. */
export const TRANSFORM_PARAMS = {
  x: z.number().default(0).describe("Left edge, in pixels."),
  y: z.number().default(0).describe("Top edge, in pixels."),
  scale: z.number().default(1).describe("Around the content's centre."),
  rotation: z
    .number()
    .default(0)
    .describe("Degrees, clockwise, around the content's centre."),
  opacity: z.number().min(0).max(1).default(1),
};

export const TRANSFORM_KEYS = Object.keys(
  TRANSFORM_PARAMS,
) as (keyof typeof TRANSFORM_PARAMS)[];
