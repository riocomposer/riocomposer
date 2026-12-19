import { type BaseSchema, schema } from "@riocomposer/core";
import type { WidgetProps } from "@riocomposer/sdk";
import {
  type Clip,
  isBinding,
  isFollow,
  isKeyframes,
  type Keyframe,
  type ModuleDefinition,
  type Time,
  z,
} from "@riocomposer/timeline";
import {
  Button,
  ButtonBar,
  SchemaForm,
  SchemaFormBody,
  useSchemaForm,
} from "@riocomposer/ui";
import { useMemo } from "react";
import { editorState, useEditorState } from "./editorState";
import { ProjectInfo } from "./ProjectInfo";
import type { CompositionView, ProjectView } from "./protocol";
import { useProjectModules } from "./rendererModules";
import { evaluateAt } from "./resolveProject";
import { useRio } from "./useRio";

type JsonField = {
  type?: string;
  enum?: (string | number)[];
  default?: unknown;
  description?: string;
  minimum?: number;
  maximum?: number;
};

const COLOUR = /colou?r|fill|stroke|background/i;
const HEX = /^#[0-9a-f]{3,8}$/i;

/** A module's params as a form schema: numbers, text, colours, switches and choices. Other kinds stay with the agent and the file. */
const paramsForm = (
  def: ModuleDefinition,
  keyframed: Set<string>,
  bound: Set<string>,
  followed: Set<string>,
) => {
  const json = z.toJSONSchema(def.params, {
    io: "input",
    unrepresentable: "any",
  }) as { properties?: Record<string, JsonField> };
  const shape: Record<string, BaseSchema<unknown>> = {};
  for (const [name, field] of Object.entries(json.properties ?? {})) {
    const follows = followed.has(name);
    const marks = keyframed.has(name)
      ? " ◆"
      : follows
        ? " ⚑"
        : bound.has(name)
          ? " ⛓"
          : "";
    const description = [
      field.description,
      keyframed.has(name)
        ? "Animated: an edit sets a keyframe at the playhead."
        : undefined,
      follows
        ? "Follows the markers' cues: change the cues on the markers to change it."
        : bound.has(name)
          ? "Bound to a source; edit it in the file or ask the agent."
          : undefined,
    ]
      .filter(Boolean)
      .join(" ");
    const meta = {
      label: `${name}${marks}`,
      description: description || undefined,
    };
    let fieldSchema: BaseSchema<unknown> | undefined;
    if (field.enum) {
      fieldSchema = schema.string().withMetadata({
        ...meta,
        renderer: "select",
        options: field.enum.map((v) => ({ value: v, label: String(v) })),
      }) as BaseSchema<unknown>;
    } else if (field.type === "number" || field.type === "integer") {
      fieldSchema = schema.number() as BaseSchema<unknown>;
      fieldSchema.withMetadata(meta);
    } else if (field.type === "boolean") {
      fieldSchema = schema.boolean().withMetadata(meta) as BaseSchema<unknown>;
    } else if (field.type === "string") {
      const colour =
        COLOUR.test(name) ||
        (typeof field.default === "string" && HEX.test(field.default));
      fieldSchema = schema.string().withMetadata({
        ...meta,
        renderer: colour
          ? "color"
          : field.default !== undefined && String(field.default).includes("\n")
            ? "multiline"
            : undefined,
      }) as BaseSchema<unknown>;
    }
    if (fieldSchema)
      shape[name] = fieldSchema.optional() as unknown as BaseSchema<unknown>;
  }
  return schema.object(shape);
};

/** Sets the value at `local` seconds: replaces a keyframe on that frame, or adds one. */
const withKeyframe = (
  keyframes: Keyframe[],
  local: number,
  value: unknown,
  fps: number,
): Keyframe[] => {
  const out = keyframes.filter(
    (k) => typeof k.t !== "number" || Math.abs(k.t - local) >= 0.5 / fps,
  );
  out.push({ t: Number(local.toFixed(4)), value } as Keyframe);
  return out.sort(
    (a, b) =>
      (typeof a.t === "number" ? a.t : 0) - (typeof b.t === "number" ? b.t : 0),
  );
};

const beatText = (t: Time | undefined) =>
  t === undefined
    ? ""
    : typeof t === "number"
      ? String(t)
      : `${t.at}${t.offset ? ` ${t.offset > 0 ? "+" : "-"} ${Math.abs(t.offset)}` : ""}`;

/** A beat's time as typed: seconds from the clip's start, or a marker (with an offset), or nothing. */
const parseBeat = (
  text: string,
  markers: Record<string, number>,
): Time | undefined => {
  const value = text.trim();
  if (!value) return undefined;
  if (/^-?\d+(\.\d+)?$/.test(value)) return Number(value);
  const match =
    /^(?:marker:)?([A-Za-z0-9_-]+)\s*(?:([+-])\s*(\d+(?:\.\d+)?))?$/.exec(
      value,
    );
  if (!match?.[1] || !(match[1] in markers))
    throw new Error(
      `Type seconds from the clip's start, or a marker: ${Object.keys(markers).join(", ") || "there are none yet"} (e.g. "${Object.keys(markers)[0] ?? "india"} - 0.2").`,
    );
  const offset = match[3] ? Number(match[3]) * (match[2] === "-" ? -1 : 1) : 0;
  return {
    at: `marker:${match[1]}`,
    ...(offset ? { offset } : {}),
  };
};

type BeatsFormProps = {
  project: ProjectView;
  clip: Clip;
  composition: CompositionView;
  run: (command: string, args?: unknown) => Promise<unknown>;
};

/** When a placed composition reaches each of its beats (ADR 0033). */
const BeatsForm = ({ project, clip, composition, run }: BeatsFormProps) => {
  const form = useSchemaForm({
    schema: schema.object(
      Object.fromEntries(
        composition.beats.map((beat) => [
          beat,
          schema
            .string()
            .withMetadata({
              label: beat,
              description:
                "Seconds from the clip's start, or a marker (a script word or a timeline marker) with an optional + or - seconds. Empty: it plays through.",
            })
            .optional() as unknown as BaseSchema<unknown>,
        ]),
      ),
    ),
    mode: "patch",
    initialValues: Object.fromEntries(
      composition.beats.map((beat) => [beat, beatText(clip.beats?.[beat])]),
    ),
    onSubmit: () => undefined,
    onPatch: async (name, value) => {
      const time = parseBeat(String(value ?? ""), project.markers);
      const beats: Record<string, Time> = { ...(clip.beats ?? {}) };
      if (time === undefined) delete beats[name];
      else beats[name] = time;
      await run("timeline.updateClip", {
        project: project.name,
        clipId: clip.id,
        changes: { beats: Object.keys(beats).length ? beats : null },
      });
    },
  });
  return (
    <section>
      <h3 className="mb-1 text-muted-foreground text-xs uppercase">Beats</h3>
      {composition.beats.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          "{composition.id}" has no beats, so it plays straight through. Open it
          and double-click a marker to make it a beat.
        </p>
      ) : (
        <>
          <p className="mb-2 text-muted-foreground text-xs">
            It plays until a beat, holds there, and goes on at the time given
            here.
          </p>
          <SchemaForm form={form}>
            <SchemaFormBody form={form} />
          </SchemaForm>
        </>
      )}
      <ButtonBar alignment="left">
        <Button
          onClick={() =>
            void run("rio.openComposition", {
              project: project.name,
              composition: composition.id,
            })
          }
        >
          Edit {composition.id}
        </Button>
      </ButtonBar>
    </section>
  );
};

type ClipFormsProps = {
  project: ProjectView;
  clip: Clip;
  def: ModuleDefinition;
  values: Record<string, unknown>;
  /** Transition modules the clip can arrive with. */
  transitions: string[];
  run: (command: string, args?: unknown) => Promise<unknown>;
};

const NO_TRANSITION = "none";

const ClipForms = ({
  project,
  clip,
  def,
  values,
  transitions,
  run,
}: ClipFormsProps) => {
  const span = project.clips[clip.id];
  const fps = project.file?.fps ?? 30;
  const raw = clip.params ?? {};
  const composition = project.compositions.find(
    (c) => !c.main && c.id === clip.module,
  );
  const keyframed = new Set(
    Object.keys(raw).filter((k) => isKeyframes(raw[k])),
  );
  const bound = new Set(Object.keys(raw).filter((k) => isBinding(raw[k])));
  const followed = new Set(Object.keys(raw).filter((k) => isFollow(raw[k])));
  const paramSchema = useMemo(
    () => paramsForm(def, keyframed, bound, followed),
    [def, keyframed, bound, followed],
  );

  const timing = useSchemaForm({
    schema: schema.object({
      start: (typeof clip.start === "number"
        ? schema.number().withMetadata({ label: "start (s)" })
        : schema
            .number()
            .withMetadata({ label: `offset from ${clip.start.at} (s)` })
      ).optional(),
      duration: schema
        .number()
        .withMetadata({ label: "duration (s)" })
        .optional(),
    }),
    mode: "patch",
    initialValues: {
      start:
        typeof clip.start === "number" ? clip.start : (clip.start.offset ?? 0),
      duration: clip.duration,
    },
    onSubmit: () => undefined,
    onPatch: async (name, value) => {
      const n = Number(value);
      if (!Number.isFinite(n)) throw new Error("Enter a number of seconds.");
      const changes =
        name === "duration"
          ? { duration: n }
          : typeof clip.start === "number"
            ? { start: n }
            : { start: { ...clip.start, offset: n || undefined } };
      await run("timeline.updateClip", {
        project: project.name,
        clipId: clip.id,
        changes,
      });
    },
  });

  const transition = useSchemaForm({
    schema: schema.object({
      module: schema
        .string()
        .withMetadata({
          label: "arrives with",
          description:
            "How this clip appears over the clip before it on its track.",
          renderer: "select",
          options: [NO_TRANSITION, ...transitions].map((value) => ({
            value,
            label: value,
          })),
        })
        .optional(),
      duration: schema.number().withMetadata({ label: "over (s)" }).optional(),
    }),
    mode: "patch",
    initialValues: {
      module: clip.transition?.module ?? NO_TRANSITION,
      duration: clip.transition?.duration ?? 0.5,
    },
    onSubmit: () => undefined,
    onPatch: async (name, value) => {
      const module =
        name === "module" ? String(value) : clip.transition?.module;
      const duration =
        name === "duration" ? Number(value) : clip.transition?.duration;
      if (name === "duration" && !(Number(value) > 0))
        throw new Error("Enter a number of seconds above 0.");
      if (name === "duration" && !clip.transition) return;
      await run("timeline.setTransition", {
        project: project.name,
        clipId: clip.id,
        module: module === NO_TRANSITION ? undefined : module,
        duration,
      });
    },
  });

  const params = useSchemaForm({
    schema: paramSchema,
    mode: "patch",
    initialValues: values,
    onSubmit: () => undefined,
    onPatch: async (name, value) => {
      const current = raw[name];
      if (isFollow(current))
        throw new Error(
          `"${name}" follows the markers' cues; change the cue on the marker where it should change.`,
        );
      if (isBinding(current))
        throw new Error(
          `"${name}" is bound to ${current.bind}; change it in the timeline file or ask the agent.`,
        );
      const local = editorState.get().time - (span?.start ?? 0);
      const next = isKeyframes(current)
        ? {
            ...current,
            keyframes: withKeyframe(current.keyframes, local, value, fps),
          }
        : value === "" || value === null
          ? undefined
          : value;
      await run("timeline.setParam", {
        project: project.name,
        clipId: clip.id,
        name,
        value: next,
      });
    },
  });

  return (
    <div className="space-y-4">
      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">Timing</h3>
        <SchemaForm form={timing}>
          <SchemaFormBody form={timing} />
        </SchemaForm>
      </section>
      {def.kind !== "effect" && (
        <section>
          <h3 className="mb-1 text-muted-foreground text-xs uppercase">
            Transition
          </h3>
          <SchemaForm form={transition}>
            <SchemaFormBody form={transition} />
          </SchemaForm>
        </section>
      )}
      {composition && (
        <BeatsForm
          project={project}
          clip={clip}
          composition={composition}
          run={run}
        />
      )}
      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">Params</h3>
        <SchemaForm form={params}>
          <SchemaFormBody form={params} />
        </SchemaForm>
      </section>
    </div>
  );
};

/** The selected clip: its timing and its module's params, at the playhead. */
export const InspectorWidget = ({ ctx }: WidgetProps) => {
  const { project, run } = useRio(ctx);
  const editor = useEditorState();
  const modules = useProjectModules(ctx, project?.name, project);
  const found = useMemo(() => {
    for (const track of project?.timeline?.tracks ?? []) {
      const clip = track.clips.find((c) => c.id === editor.selected);
      if (clip) return { clip, track };
    }
    return undefined;
  }, [project, editor.selected]);

  if (!project?.timeline)
    return (
      <p className="p-4 text-muted-foreground text-sm">Select a project.</p>
    );
  if (!found) return <ProjectInfo project={project} />;
  const { clip, track } = found;
  const def = modules.lookup(clip.module);
  const span = project.clips[clip.id];
  const keyframedValues =
    def && span ? evaluateAt(project, clip, def, span, editor.time) : {};
  const formKey = `${clip.id}:${JSON.stringify(clip)}:${Object.keys(clip.params ?? {}).some((k) => isKeyframes(clip.params?.[k])) ? editor.time : ""}`;

  return (
    <div className="h-full overflow-y-auto p-3 text-sm">
      <header className="mb-3">
        <h2 className="font-medium">{clip.id}</h2>
        <p className="text-muted-foreground text-xs">
          {def?.title ?? clip.module} on {track.name ?? track.id}
          {span
            ? ` · ${span.start.toFixed(2)}s → ${span.end.toFixed(2)}s`
            : " · not placed"}
        </p>
        {def?.description && (
          <p className="mt-1 text-muted-foreground text-xs">
            {def.description}
          </p>
        )}
      </header>
      {def ? (
        <ClipForms
          key={formKey}
          project={project}
          clip={clip}
          def={def}
          values={keyframedValues}
          transitions={modules.ids.filter(
            (id) => modules.lookup(id)?.kind === "transition",
          )}
          run={run}
        />
      ) : (
        <p className="text-warning text-xs">
          There is no module "{clip.module}".
        </p>
      )}
    </div>
  );
};
