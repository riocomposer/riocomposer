import { z } from "zod";
import {
  defineModule,
  type ModuleDefinition,
  TRANSFORM_PARAMS,
} from "./module";

const color = z
  .string()
  .regex(
    /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i,
    "A colour is #rgb, #rrggbb or #rrggbbaa.",
  );

const rect = defineModule({
  kind: "visual",
  title: "Rectangle",
  description: "A filled rectangle, optionally rounded.",
  params: z.object({
    ...TRANSFORM_PARAMS,
    width: z.number().positive().default(200),
    height: z.number().positive().default(200),
    color: color.default("#ffffff"),
    radius: z.number().min(0).default(0),
  }),
  draw: ({ ctx, params: p }) => {
    ctx.fillStyle = p.color;
    ctx.beginPath();
    if (p.radius > 0) ctx.roundRect(0, 0, p.width, p.height, p.radius);
    else ctx.rect(0, 0, p.width, p.height);
    ctx.fill();
    return { width: p.width, height: p.height };
  },
});

const text = defineModule({
  kind: "visual",
  title: "Text",
  description: "A line or block of text. Lines break at \\n.",
  params: z.object({
    ...TRANSFORM_PARAMS,
    text: z.string(),
    size: z.number().positive().default(64).describe("Font size, in pixels."),
    color: color.default("#ffffff"),
    font: z.string().default("system-ui, -apple-system, Helvetica, sans-serif"),
    weight: z.number().int().min(100).max(900).default(600),
    align: z.enum(["left", "center", "right"]).default("left"),
    lineHeight: z
      .number()
      .positive()
      .default(1.15)
      .describe("A multiple of the font size."),
  }),
  draw: ({ ctx, params: p }) => {
    const lines = p.text.split("\n");
    ctx.font = `${p.weight} ${p.size}px ${p.font}`;
    ctx.textBaseline = "alphabetic";
    const widths = lines.map((line) => ctx.measureText(line).width);
    const width = Math.ceil(Math.max(0, ...widths));
    const ascent = p.size * 0.8;
    const step = p.size * p.lineHeight;
    ctx.fillStyle = p.color;
    lines.forEach((line, i) => {
      const w = widths[i] ?? 0;
      const x =
        p.align === "center"
          ? (width - w) / 2
          : p.align === "right"
            ? width - w
            : 0;
      ctx.fillText(line, x, ascent + i * step);
    });
    return {
      width,
      height: Math.ceil(step * (lines.length - 1) + p.size * 1.05),
    };
  },
});

const image = defineModule({
  kind: "visual",
  title: "Image",
  description: "A picture from the project's or workspace's assets.",
  params: z.object({
    ...TRANSFORM_PARAMS,
    src: z
      .string()
      .describe('Path relative to the project, e.g. "assets/star.svg".'),
    width: z.number().positive().optional(),
    height: z.number().positive().optional(),
    fit: z.enum(["contain", "cover", "fill"]).default("contain"),
  }),
  assets: (p) => [p.src],
  draw: ({ ctx, params: p, image: load }) => {
    const img = load(p.src);
    if (!img) return undefined;
    const width =
      p.width ?? (p.height ? (img.width * p.height) / img.height : img.width);
    const height =
      p.height ?? (p.width ? (img.height * p.width) / img.width : img.height);
    if (p.fit === "fill") {
      ctx.drawImage(img as never, 0, 0, width, height);
    } else {
      const k =
        p.fit === "cover"
          ? Math.max(width / img.width, height / img.height)
          : Math.min(width / img.width, height / img.height);
      const w = img.width * k;
      const h = img.height * k;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width, height);
      ctx.clip();
      ctx.drawImage(img as never, (width - w) / 2, (height - h) / 2, w, h);
      ctx.restore();
    }
    return { width, height };
  },
});

const crossfade = defineModule({
  kind: "transition",
  title: "Crossfade",
  description: "Fades from the previous clip into this one.",
  params: z.object({}),
  shader:
    "void main() { o = mix(texture(u0, uv), texture(u1, uv), uProgress); }",
});

const wipe = defineModule({
  kind: "transition",
  title: "Wipe",
  description: "A soft edge sweeps across, revealing this clip.",
  params: z.object({
    angle: z.number().default(0).describe("Degrees; 0 sweeps left to right."),
    softness: z.number().min(0).max(1).default(0.08),
  }),
  shader: `void main() {
    float a = radians(uAngle);
    vec2 d = vec2(cos(a), sin(a));
    float span = abs(d.x) + abs(d.y);
    float pos = (dot(uv - 0.5, d) / span) + 0.5;
    float edge = uProgress * (1.0 + uSoftness) - uSoftness * 0.5;
    float m = smoothstep(edge - uSoftness * 0.5, edge + uSoftness * 0.5, pos);
    o = mix(texture(u1, uv), texture(u0, uv), m);
  }`,
});

const slide = defineModule({
  kind: "transition",
  title: "Slide",
  description: "This clip pushes the previous one out to the left.",
  params: z.object({}),
  shader: `void main() {
    float p = uProgress * uProgress * (3.0 - 2.0 * uProgress);
    vec2 a = uv + vec2(p, 0.0);
    vec2 b = uv - vec2(1.0 - p, 0.0);
    o = a.x <= 1.0 ? texture(u0, a) : texture(u1, b);
  }`,
});

const blur = defineModule({
  kind: "effect",
  title: "Blur",
  description: "Softens the layer.",
  params: z.object({
    radius: z.number().min(0).default(8).describe("Pixels."),
  }),
  shader: `void main() {
    vec2 px = uRadius / uResolution / 3.0;
    vec4 sum = vec4(0.0);
    float total = 0.0;
    for (int x = -3; x <= 3; x++) {
      for (int y = -3; y <= 3; y++) {
        float w = exp(-float(x * x + y * y) / 8.0);
        sum += texture(u0, uv + vec2(float(x), float(y)) * px) * w;
        total += w;
      }
    }
    o = sum / total;
  }`,
});

const vignette = defineModule({
  kind: "effect",
  title: "Vignette",
  description: "Darkens the edges.",
  params: z.object({
    amount: z.number().min(0).max(1).default(0.5),
    softness: z.number().min(0.01).max(1).default(0.45),
  }),
  shader: `void main() {
    vec4 c = texture(u0, uv);
    float d = distance(uv, vec2(0.5)) * 1.414;
    float v = 1.0 - uAmount * smoothstep(1.0 - uSoftness, 1.0, d);
    o = vec4(c.rgb * v, c.a);
  }`,
});

const grade = defineModule({
  kind: "effect",
  title: "Grade",
  description:
    "Colour grade: saturation (0 is black and white), brightness and contrast. As a clip, it grades every track below it.",
  params: z.object({
    saturation: z.number().min(0).max(3).default(1),
    brightness: z.number().min(-1).max(1).default(0),
    contrast: z.number().min(0).max(3).default(1),
  }),
  shader: `void main() {
    vec4 c = texture(u0, uv);
    vec3 rgb = c.a > 0.0 ? c.rgb / c.a : c.rgb;
    float luma = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    rgb = mix(vec3(luma), rgb, uSaturation);
    rgb = (rgb - 0.5) * uContrast + 0.5 + uBrightness;
    o = vec4(clamp(rgb, 0.0, 1.0) * c.a, c.a);
  }`,
});

/** The modules every workspace has. */
export const BUILTIN_MODULES: Record<string, ModuleDefinition> = {
  rect: rect as unknown as ModuleDefinition,
  text: text as unknown as ModuleDefinition,
  image: image as unknown as ModuleDefinition,
  crossfade: crossfade as unknown as ModuleDefinition,
  wipe: wipe as unknown as ModuleDefinition,
  slide: slide as unknown as ModuleDefinition,
  blur: blur as unknown as ModuleDefinition,
  vignette: vignette as unknown as ModuleDefinition,
  grade: grade as unknown as ModuleDefinition,
};
