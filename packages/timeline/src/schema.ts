import { z } from "zod";

export const ANCHOR_PATTERN =
  /^(marker:[A-Za-z0-9_-]+|clip:[A-Za-z0-9_-]+\.(start|end))$/;

export const AnchorSchema = z
  .object({
    at: z
      .string()
      .regex(
        ANCHOR_PATTERN,
        'An anchor is "marker:<id>", "clip:<id>.start" or "clip:<id>.end".',
      )
      .describe(
        'What this time follows: "marker:<id>", "clip:<id>.start" or "clip:<id>.end".',
      ),
    offset: z
      .number()
      .optional()
      .describe("Seconds after (or, negative, before) the anchor."),
  })
  .strict();

export const TimeSchema = z
  .union([z.number(), AnchorSchema])
  .describe("Seconds, or an anchor that the time follows.");

export const EASES = ["linear", "in", "out", "inOut", "hold"] as const;

export const KeyframeSchema = z
  .object({
    t: TimeSchema.describe(
      "Seconds from the clip's start, or an anchor (an absolute moment).",
    ),
    value: z.unknown(),
    ease: z
      .enum(EASES)
      .optional()
      .describe("How the value arrives at this keyframe. Default linear."),
  })
  .strict();

export const KeyframesSchema = z
  .object({ keyframes: z.array(KeyframeSchema).min(1) })
  .strict();

export const BIND_SOURCES = ["time", "clip.time", "clip.progress"] as const;

export const BindingSchema = z
  .object({
    bind: z
      .string()
      .describe(
        'Where the value comes from: "time", "clip.time" or "clip.progress" (more sources arrive with narration).',
      ),
    map: z
      .object({
        from: z.tuple([z.number(), z.number()]).optional(),
        to: z.tuple([z.number(), z.number()]).optional(),
      })
      .strict()
      .optional()
      .describe("Maps the source's range `from` linearly onto `to`."),
  })
  .strict();

export const FollowSchema = z
  .object({
    follow: z
      .literal("cues")
      .describe(
        "Take the value from the cues of the markers, in time order: a marker's cue gives this param's value under the param's name.",
      ),
    transition: z
      .number()
      .min(0)
      .optional()
      .describe(
        "Seconds the move from one cue's value to the next takes. Default 0.8.",
      ),
    lead: z
      .number()
      .optional()
      .describe(
        "Seconds before each cue the move starts. Default: the transition, so the value arrives exactly on the cue.",
      ),
    ease: z
      .enum(EASES)
      .optional()
      .describe("How the move goes. Default inOut."),
    initial: z.unknown().optional().describe("The value before the first cue."),
  })
  .strict();

export const ParamValueSchema = z.unknown();

const id = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/, "Ids use letters, digits, - and _.");

export const EffectSchema = z
  .object({
    module: z.string().min(1).describe('An effect module, e.g. "blur".'),
    params: z.record(z.string(), ParamValueSchema).optional(),
  })
  .strict();

export const TransitionSchema = z
  .object({
    module: z
      .string()
      .min(1)
      .describe('A transition module, e.g. "crossfade" or "wipe".'),
    duration: z.number().positive().describe("Seconds, from the clip's start."),
    params: z.record(z.string(), ParamValueSchema).optional(),
  })
  .strict();

export const ClipSchema = z
  .object({
    id,
    module: z
      .string()
      .min(1)
      .describe('The module that draws the clip, e.g. "rect" or "world-map".'),
    start: TimeSchema,
    duration: z.number().positive().describe("Seconds."),
    params: z.record(z.string(), ParamValueSchema).optional(),
    effects: z
      .array(EffectSchema)
      .optional()
      .describe("Shader passes on the clip's picture, in order."),
    transition: TransitionSchema.optional().describe(
      "How this clip arrives over the clip before it on the same track.",
    ),
    beats: z
      .record(z.string(), TimeSchema)
      .optional()
      .describe(
        "When the composition this clip places reaches each of its beats, by beat id: seconds from the clip's start, or an anchor (often a script marker). The composition holds at a beat until then. Beats not listed are played straight through.",
      ),
  })
  .strict();

export const TrackSchema = z
  .object({
    id,
    name: z.string().optional(),
    hidden: z
      .boolean()
      .optional()
      .describe("A hidden track is not drawn, in the viewport or in renders."),
    clips: z.array(ClipSchema),
  })
  .strict();

export const CueSchema = z
  .record(z.string(), z.unknown())
  .describe(
    'Values this marker gives to params that follow cues, by param name, e.g. { "focus": "BR" }.',
  );

export const MarkerSchema = z
  .object({
    id,
    at: TimeSchema,
    note: z.string().optional(),
    cue: CueSchema.optional(),
    beat: z
      .boolean()
      .optional()
      .describe(
        "In a composition: a moment the clip placing it can trigger. The composition holds here until the clip's `beats` says to go on.",
      ),
  })
  .strict();

const format = z.number().int().positive().describe("The file format version.");
const $schema = z.string().optional();

export const TimelineSchema = z
  .object({
    $schema,
    format,
    markers: z.array(MarkerSchema).optional(),
    tracks: z
      .array(TrackSchema)
      .describe("Draw order: the first track is at the back."),
  })
  .strict();

export const ProjectSchema = z
  .object({
    $schema,
    format,
    name: z.string(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
    timeline: z
      .string()
      .describe("The main timeline, relative to the project folder."),
    script: z
      .string()
      .optional()
      .describe("The narration script, relative to the project folder."),
    words: z
      .string()
      .optional()
      .describe(
        "Timed words of the narration, relative to the project folder.",
      ),
  })
  .strict();

export const WorkspaceSchema = z
  .object({
    $schema,
    format,
    name: z.string(),
  })
  .strict();

export const TimedWordsSchema = z.array(
  z.object({ text: z.string(), start: z.number(), end: z.number() }),
);

export type Anchor = z.infer<typeof AnchorSchema>;
export type Time = z.infer<typeof TimeSchema>;
export type Ease = (typeof EASES)[number];
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type Keyframes = z.infer<typeof KeyframesSchema>;
export type Binding = z.infer<typeof BindingSchema>;
export type Clip = z.infer<typeof ClipSchema>;
export type Effect = z.infer<typeof EffectSchema>;
export type Transition = z.infer<typeof TransitionSchema>;
export type Track = z.infer<typeof TrackSchema>;
export type Marker = z.infer<typeof MarkerSchema>;
export type Cue = z.infer<typeof CueSchema>;
export type Follow = z.infer<typeof FollowSchema>;
export type Timeline = z.infer<typeof TimelineSchema>;
export type ProjectFile = z.infer<typeof ProjectSchema>;
export type WorkspaceFile = z.infer<typeof WorkspaceSchema>;
export type TimedWord = z.infer<typeof TimedWordsSchema>[number];

export type FileKind = "workspace" | "project" | "timeline";

export const FILE_SCHEMAS = {
  workspace: WorkspaceSchema,
  project: ProjectSchema,
  timeline: TimelineSchema,
} as const;

export const isKeyframes = (value: unknown): value is Keyframes =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "keyframes" in value;

export const isFollow = (value: unknown): value is Follow =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "follow" in value;

export const isBinding = (value: unknown): value is Binding =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  "bind" in value;

/** JSON Schemas of the parts of a timeline, for describing operations' arguments (e.g. to a model). */
export const partJsonSchemas = () => {
  const of = (schema: z.ZodType) =>
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Record<
      string,
      unknown
    >;
  return {
    time: of(TimeSchema),
    clip: of(ClipSchema),
    marker: of(MarkerSchema),
    transition: of(TransitionSchema),
    effect: of(EffectSchema),
    track: of(TrackSchema.partial({ clips: true })),
  };
};

/** JSON Schemas of the Rio files, for editors (`$schema`) and for the agent. */
export const jsonSchemas = (): Record<FileKind, Record<string, unknown>> => ({
  workspace: z.toJSONSchema(WorkspaceSchema, { io: "input" }) as Record<
    string,
    unknown
  >,
  project: z.toJSONSchema(ProjectSchema, { io: "input" }) as Record<
    string,
    unknown
  >,
  timeline: z.toJSONSchema(TimelineSchema, { io: "input" }) as Record<
    string,
    unknown
  >,
});
