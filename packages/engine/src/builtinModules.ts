import { defineModule } from "@riocomposer/timeline";
import { z } from "zod";

const color = z
  .string()
  .regex(
    /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
    "A colour is #rgb, #rrggbb or #rrggbbaa.",
  );
const transform = {
  x: z.number().default(0).describe("Left edge, in pixels."),
  y: z.number().default(0).describe("Top edge, in pixels."),
  rotation: z.number().default(0).describe("Degrees, clockwise."),
  scale: z.number().default(1),
  opacity: z.number().min(0).max(1).default(1),
};

/** The modules every workspace has. Enough to make the moving-square benchmark (B1). */
export const BUILTIN_MODULES = {
  rect: defineModule({
    kind: "visual",
    title: "Rectangle",
    description: "A filled rectangle, optionally rounded.",
    params: z.object({
      ...transform,
      width: z.number().positive().default(200),
      height: z.number().positive().default(200),
      color: color.default("#ffffff"),
      radius: z.number().min(0).default(0),
    }),
  }),
  text: defineModule({
    kind: "visual",
    title: "Text",
    description: "A line or block of text.",
    params: z.object({
      ...transform,
      text: z.string(),
      size: z.number().positive().default(64).describe("Font size, in pixels."),
      color: color.default("#ffffff"),
      font: z.string().default("Inter"),
      weight: z.number().int().min(100).max(900).default(600),
      align: z.enum(["left", "center", "right"]).default("left"),
    }),
  }),
  image: defineModule({
    kind: "visual",
    title: "Image",
    description: "A picture from the project's or workspace's assets.",
    params: z.object({
      ...transform,
      src: z
        .string()
        .describe('Path relative to the project, e.g. "assets/star.svg".'),
      width: z.number().positive().optional(),
      height: z.number().positive().optional(),
      fit: z.enum(["contain", "cover", "fill"]).default("contain"),
    }),
  }),
};
