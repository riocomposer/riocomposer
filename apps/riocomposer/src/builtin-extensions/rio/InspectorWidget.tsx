import { type BaseSchema, schema } from "@riocomposer/core";
import type { WidgetProps } from "@riocomposer/sdk";
import {
  type Clip,
  evaluateParams,
  isBinding,
  isFollow,
  isKeyframes,
  type Keyframe,
  type ModuleDefinition,
  z,
} from "@riocomposer/timeline";
import { SchemaForm, SchemaFormBody, useSchemaForm } from "@riocomposer/ui";
import { useMemo } from "react";
import { editorState, useEditorState } from "./editorState";
import { ProjectInfo } from "./ProjectInfo";
import type { ProjectView } from "./protocol";
import { useProjectModules } from "./rendererModules";
import { resolveProject } from "./resolveProject";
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

/** The values the form shows: literals as written, animated params as they are at the playhead. */
const evaluateAt = (
  project: ProjectView,
  clip: Clip,
  def: ModuleDefinition,
  span: { start: number; end: number },
  time: number,
): Record<string, unknown> => {
  const resolved = resolveProject(project);
  if (!resolved) return {};
  const duration = span.end - span.start;
  const local = Math.max(0, Math.min(time - span.start, duration));
  const values = evaluateParams(
    clip.params,
    local,
    { start: span.start, duration },
    resolved,
    () => undefined,
    "params",
  );
  const parsed = def.params.safeParse(values);
  return parsed.success ? (parsed.data as Record<string, unknown>) : values;
};
