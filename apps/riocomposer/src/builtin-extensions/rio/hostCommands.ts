import {
  type CommandSpec,
  content,
  defineCommand,
  image,
  text,
} from "@riocomposer/core";
import type { HostContext } from "@riocomposer/sdk/host";
import {
  ClipSchema,
  EffectSchema,
  MarkerSchema,
  type TimelineOp,
  TimeSchema,
  TrackSchema,
  TransitionSchema,
} from "@riocomposer/timeline";
import { z } from "zod";
import * as file from "../../common/fileTools";
import type { RioHost } from "./host";
import type { ProjectView } from "./protocol";

const category = "Rio";

const project = z
  .string()
  .optional()
  .describe("The project; the selected one when omitted.");

const seconds = z.number().min(0).describe("Seconds.");

const summary = (view: ProjectView) => ({
  project: view.name,
  problems: view.diagnostics
    .filter((d) => d.severity !== "info")
    .map((d) => `${d.severity}: ${d.path ?? d.file ?? ""} ${d.message}`),
  canUndo: view.canUndo,
});

const when = (at: number | undefined) =>
  at === undefined ? "at the playhead" : `at ${Number(at.toFixed(2))}s`;

/**
 * Rio's data commands, which run here beside the workspace they read and
 * change (ADR 0030). What only the screen knows, such as the playhead, they
 * ask the workbench for through `rio.editorState`.
 */
export const rioHostCommands = (
  ctx: HostContext,
  host: RioHost,
): CommandSpec[] => {
  const { methods } = host;

  const playhead = async () =>
    (await ctx.commands.execute<{ time: number }>("rio.editorState")).time;

  /** A command that is one timeline operation, undoable, on a project. */
  const op = <A extends { project?: string }>(spec: {
    id: string;
    title: string;
    description: string;
    args: z.ZodType<A>;
    toOp: (args: A) => TimelineOp;
    describe: (args: A) => string;
  }): CommandSpec<A> => ({
    id: spec.id,
    title: spec.title,
    category,
    hidden: true,
    description: spec.description,
    approval: "agent",
    args: spec.args,
    describe: spec.describe,
    execute: async (args) =>
      summary(
        await methods.apply(args.project, spec.toOp(args), spec.describe(args)),
      ),
  });

  const files = { category, hidden: true } as const;
  return [
    defineCommand({
      ...files,
      id: "rio.readFile",
      title: "Read workspace text",
      args: file.read,
      execute: ({ path, offset }) => host.files.read(path, offset),
    }),
    defineCommand({
      ...files,
      id: "rio.listFiles",
      title: "List workspace files",
      args: file.list,
      execute: ({ directory }) => host.files.list(directory),
    }),
    defineCommand({
      ...files,
      id: "rio.searchFiles",
      title: "Search workspace text",
      args: file.search,
      execute: ({ directory, query }) => host.files.list(directory, query),
    }),
    defineCommand({
      ...files,
      id: "rio.prepareFiles",
      title: "Prepare file changes",
      args: file.batch,
      execute: (args) => host.files.prepare(args),
    }),
    defineCommand({
      ...files,
      id: "rio.prepareUndoFiles",
      title: "Prepare undo of last file batch",
      args: z.object({}),
      execute: () => host.files.prepare(),
    }),
    defineCommand({
      ...files,
      id: "rio.applyFiles",
      title: "Review workspace changes",
      approval: "agent",
      args: z.object({ id: z.string() }),
      describe: ({ id }) => host.files.describe(id),
      execute: ({ id }) => host.applyFiles(id),
    }),
    defineCommand({
      id: "timeline.addMarker",
      title: "Add Marker at Playhead",
      category,
      description:
        'Adds a timeline marker named m1, m2… at the playhead (or at "at", in seconds), optionally with a cue. Returns its id.',
      approval: "agent",
      args: z.object({
        project,
        at: seconds.optional(),
        cue: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('e.g. { "focus": "GB" }'),
      }),
      describe: (a) => `Add a marker ${when(a.at)}`,
      execute: async (args, { commands }) => {
        const view = await methods.project(args.project);
        let n = (view.timeline?.markers?.length ?? 0) + 1;
        while (view.markers[`m${n}`] !== undefined) n++;
        const marker = {
          id: `m${n}`,
          at: args.at ?? (await playhead()),
          ...(args.cue ? { cue: args.cue } : {}),
        };
        await commands.execute("timeline.setMarker", {
          project: view.name,
          marker,
        });
        return { markerId: marker.id };
      },
    }),
    defineCommand({
      id: "timeline.addAdjustment",
      title: "Add Adjustment Clip at Playhead",
      category,
      description:
        'Adds an adjustment clip: an effect module (default "grade") that filters every track below it while it lasts. It goes on the front track, at the playhead or "at", for "duration" seconds (default 3); a new "adjust" track is made if the front track has a clip there. Returns its id.',
      approval: "agent",
      args: z.object({
        project,
        module: z.string().optional().describe("An effect module."),
        at: seconds.optional(),
        duration: z.number().positive().optional(),
        params: z.record(z.string(), z.unknown()).optional(),
      }),
      describe: (a) => `Add a ${a.module ?? "grade"} adjustment ${when(a.at)}`,
      execute: async (args, { commands }) => {
        const view = await methods.project(args.project);
        const at = args.at ?? (await playhead());
        const duration = args.duration ?? 3;
        const module = args.module ?? "grade";
        let n = 1;
        while (view.clips[`${module}${n}`] !== undefined) n++;
        const id = `${module}${n}`;
        const tracks = view.timeline?.tracks ?? [];
        const front = tracks[tracks.length - 1];
        const free = front?.clips.every((c) => {
          const span = view.clips[c.id];
          return !span || span.end <= at || span.start >= at + duration;
        });
        let trackId = front?.id;
        if (!free) {
          let t = 1;
          trackId = "adjust";
          while (tracks.some((tr) => tr.id === trackId))
            trackId = `adjust${++t}`;
          await commands.execute("timeline.addTrack", {
            project: view.name,
            track: { id: trackId, name: "adjust" },
          });
        }
        await commands.execute("timeline.insertClip", {
          project: view.name,
          trackId,
          clip: {
            id,
            module,
            start: Number(at.toFixed(3)),
            duration,
            ...(args.params ? { params: args.params } : {}),
          },
        });
        return { clipId: id, trackId };
      },
    }),
    defineCommand({
      id: "rio.trustWorkspace",
      title: "Trust This Workspace",
      category,
      description:
        "Lets the open workspace's own module code (modules/*.ts) run, so its modules load and clips using them are checked.",
      approval: "agent",
      describe: () => "Trust this workspace and run its module code",
      execute: async () => (await methods.trust()).trusted,
    }),
    defineCommand({
      id: "rio.workspaceSummary",
      title: "Workspace Summary",
      category,
      hidden: true,
      description:
        "The open workspace: its folder, whether it is trusted, its projects with their error counts, and the selected project.",
      execute: async () => {
        const { recent: _, ...state } = await methods.state();
        return state;
      },
    }),
    defineCommand({
      id: "rio.exportVideo",
      title: "Export Video",
      category,
      description:
        "Renders a project to an MP4 with the viewport's compositor, by default to <project>/renders/<name>.mp4 (a path is relative to the workspace). Waits until the file is written and returns its path. One export runs at a time.",
      approval: "agent",
      args: z.object({
        project,
        path: z.string().optional().describe("Where to write the MP4."),
        from: seconds.optional(),
        to: seconds.optional(),
      }),
      describe: (a) =>
        `Export ${a.project ?? "the selected project"} to ${a.path ?? "its renders folder"}`,
      execute: async ({ project: name, ...options }) => {
        const result = await methods.exportVideo(name, options);
        ctx.notify(
          `Exported ${result.frames} frames in ${result.seconds.toFixed(1)} s: ${result.path}`,
        );
        return result;
      },
    }),
    defineCommand({
      id: "rio.cancelExport",
      title: "Cancel Export",
      category,
      description: "Stops the export that is running; nothing is written.",
      execute: async () => {
        await methods.cancelExport();
      },
    }),
    defineCommand({
      id: "rio.snapshot",
      title: "Save Frame as PNG",
      category,
      description:
        "Writes the frame at a time (default: the playhead) as a PNG, by default to <project>/renders/<name>-<time>.png (a path is relative to the workspace). To look at frames yourself, run rio.look instead.",
      approval: "agent",
      args: z.object({
        project,
        at: seconds.optional(),
        path: z.string().optional(),
      }),
      describe: (a) => `Save the frame ${when(a.at)} as a PNG`,
      execute: async (args) => {
        const view = await methods.project(args.project);
        const at = args.at ?? (await playhead());
        const path =
          args.path ??
          `${view.dir}/renders/${view.name}-${at.toFixed(2).replace(".", "_")}s.png`;
        const result = await methods.snapshot(view.name, [at], { path });
        const written = result.frames[0]?.path;
        if (written) ctx.notify(`Saved ${written}`);
        return { path: written, warnings: result.warnings };
      },
    }),
    defineCommand({
      id: "rio.look",
      title: "Look at Frames",
      category,
      hidden: true,
      description:
        "Shows you frames of a Rio project as pictures, drawn exactly as the export draws them. Use it after an edit to check what you made: positions, colours, overflowing text, what is on screen at a marker. Up to 6 times at once.",
      args: z.object({
        project,
        at: z.array(seconds).min(1).max(6).describe("Times in seconds."),
        width: z
          .number()
          .int()
          .min(160)
          .max(1920)
          .optional()
          .describe("Width of each picture in pixels. Default 960."),
      }),
      execute: async ({ project: name, at, width }) => {
        const result = await methods.snapshot(name, at, {
          maxWidth: width ?? 960,
        });
        return content(
          text(
            [
              `${name ?? "The selected project"} at ${at.map((t) => `${t}s`).join(", ")}, in that order.`,
              ...result.warnings.map((w) => `Warning: ${w}`),
            ].join("\n"),
          ),
          ...result.frames.flatMap((f) =>
            f.png ? [image(Buffer.from(f.png).toString("base64"))] : [],
          ),
        );
      },
    }),
    defineCommand({
      id: "rio.check",
      title: "Check Workspace",
      category,
      description:
        "Every problem in the workspace's files, with the file and the path inside it. Same as `rio check`.",
      execute: async () => {
        const result = await methods.check();
        const errors = [
          ...result.diagnostics,
          ...result.projects.flatMap((p) => p.diagnostics),
        ].filter((d) => d.severity === "error").length;
        ctx.notify(
          errors
            ? `${errors} problem${errors > 1 ? "s" : ""} found`
            : "No problems found",
          errors ? "error" : "info",
        );
        return result;
      },
    }),
    defineCommand({
      id: "rio.timeline",
      title: "Show Timeline as Text",
      category,
      hidden: true,
      description:
        "A project's timeline as text: tracks, clips with resolved times, markers, problems. With `at`, what is on screen at that second and every param's value.",
      args: z.object({
        project,
        at: z.number().optional().describe("Seconds."),
      }),
      execute: ({ project: name, at }) => methods.timelineText(name, at),
    }),
    defineCommand({
      id: "rio.listModules",
      title: "List Modules",
      category,
      hidden: true,
      description:
        "The modules a project's clips can use (built in, the workspace's and the project's own), each with the JSON Schema of its params.",
      args: z.object({ project }),
      execute: ({ project: name }) => methods.modules(name),
    }),
    op({
      id: "timeline.addTrack",
      title: "Add Track",
      description: "Adds a track. The first track is drawn at the back.",
      args: z.object({
        project,
        track: TrackSchema.partial({ clips: true }),
        index: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Where it goes; the end (front) when omitted."),
      }),
      toOp: (a) => ({
        op: "addTrack",
        track: { clips: [], ...a.track },
        index: a.index,
      }),
      describe: (a) => `Add track "${a.track.id}"`,
    }),
    op({
      id: "timeline.removeTrack",
      title: "Remove Track",
      description: "Removes a track and its clips.",
      args: z.object({
        project,
        trackId: z.string(),
      }),
      toOp: (a) => ({ op: "removeTrack", trackId: a.trackId }),
      describe: (a) => `Remove track "${a.trackId}" and its clips`,
    }),
    op({
      id: "timeline.updateTrack",
      title: "Update Track",
      description:
        "Renames a track (name null removes the name) or hides it: a hidden track is not drawn, in the viewport or in renders.",
      args: z.object({
        project,
        trackId: z.string(),
        name: z.string().nullable().optional(),
        hidden: z.boolean().optional(),
      }),
      toOp: (a) => ({
        op: "updateTrack",
        trackId: a.trackId,
        changes: {
          ...(a.name !== undefined ? { name: a.name } : {}),
          ...(a.hidden !== undefined ? { hidden: a.hidden } : {}),
        },
      }),
      describe: (a) =>
        a.hidden !== undefined
          ? `${a.hidden ? "Hide" : "Show"} track "${a.trackId}"`
          : `Rename track "${a.trackId}"`,
    }),
    op({
      id: "timeline.insertClip",
      title: "Insert Clip",
      description:
        "Adds a clip to a track. See rio.listModules for modules and their params.",
      args: z.object({
        project,
        trackId: z.string(),
        clip: ClipSchema,
        index: z.number().int().min(0).optional(),
      }),
      toOp: (a) => ({
        op: "insertClip",
        trackId: a.trackId,
        clip: a.clip,
        index: a.index,
      }),
      describe: (a) => `Add clip "${a.clip.id}" to track "${a.trackId}"`,
    }),
    op({
      id: "timeline.updateClip",
      title: "Update Clip",
      description:
        "Moves, retimes or re-modules a clip, moves it to another track, or sets its transition or effects.",
      args: z.object({
        project,
        clipId: z.string(),
        changes: z.object({
          start: TimeSchema.optional(),
          duration: z.number().positive().optional(),
          module: z.string().optional(),
          transition: TransitionSchema.nullable()
            .optional()
            .describe("null removes it."),
          effects: z
            .array(EffectSchema)
            .nullable()
            .optional()
            .describe("Shader passes on the clip; null removes them."),
          trackId: z.string().optional(),
          index: z.number().int().min(0).optional(),
        }),
      }),
      toOp: (a) => ({
        op: "updateClip",
        clipId: a.clipId,
        changes: a.changes,
      }),
      describe: (a) =>
        `Change clip "${a.clipId}": ${JSON.stringify(a.changes)}`,
    }),
    op({
      id: "timeline.setTransition",
      title: "Set Transition",
      description:
        'How a clip arrives over the clip before it on its track: a transition module ("crossfade", "wipe", "slide", or a workspace one) lasting "duration" seconds from the clip\'s start. Omit module to remove it.',
      args: z.object({
        project,
        clipId: z.string(),
        module: z.string().optional(),
        duration: z.number().positive().optional(),
        params: z.record(z.string(), z.unknown()).optional(),
      }),
      toOp: (a) => ({
        op: "updateClip",
        clipId: a.clipId,
        changes: {
          transition: a.module
            ? {
                module: a.module,
                duration: a.duration ?? 0.5,
                ...(a.params ? { params: a.params } : {}),
              }
            : null,
        },
      }),
      describe: (a) =>
        a.module
          ? `Give clip "${a.clipId}" a ${a.duration ?? 0.5}s ${a.module}`
          : `Remove the transition of clip "${a.clipId}"`,
    }),
    op({
      id: "timeline.removeClip",
      title: "Remove Clip",
      description: "Removes a clip.",
      args: z.object({
        project,
        clipId: z.string(),
      }),
      toOp: (a) => ({ op: "removeClip", clipId: a.clipId }),
      describe: (a) => `Remove clip "${a.clipId}"`,
    }),
    op({
      id: "timeline.setParam",
      title: "Set Param",
      description:
        'Sets one param of a clip: a value, { "keyframes": [{ "t", "value", "ease"? }] } (t is seconds from the clip start, or an anchor such as { "at": "marker:brazil", "offset": -0.4 }), or { "bind": "clip.progress", "map"?: { "to": [a, b] } }. Omit value to remove the param.',
      args: z.object({
        project,
        clipId: z.string(),
        name: z.string(),
        value: z.unknown().optional(),
      }),
      toOp: (a) => ({
        op: "setParam",
        clipId: a.clipId,
        name: a.name,
        value: a.value,
      }),
      describe: (a) =>
        a.value === undefined
          ? `Remove "${a.name}" from clip "${a.clipId}"`
          : `Set "${a.name}" of clip "${a.clipId}" to ${JSON.stringify(a.value).slice(0, 80)}`,
    }),
    op({
      id: "timeline.setMarker",
      title: "Set Marker",
      description:
        'Adds or moves a timeline marker (a beat, a cut, a plain time). A marker may carry a cue, e.g. { "focus": "GB" }, for params that follow cues. Narration markers live in script.md as Word{#id} or Word{#id focus=GB}.',
      args: z.object({
        project,
        marker: MarkerSchema,
      }),
      toOp: (a) => ({ op: "setMarker", marker: a.marker }),
      describe: (a) => `Set marker "${a.marker.id}"`,
    }),
    op({
      id: "timeline.removeMarker",
      title: "Remove Marker",
      description: "Removes a timeline marker.",
      args: z.object({
        project,
        markerId: z.string(),
      }),
      toOp: (a) => ({ op: "removeMarker", markerId: a.markerId }),
      describe: (a) => `Remove marker "${a.markerId}"`,
    }),
    defineCommand({
      id: "timeline.undo",
      title: "Undo Timeline Change",
      category,
      description:
        "Undoes the last change to a project's timeline, including edits made to the file outside Rio.",
      approval: "agent",
      args: z.object({ project }),
      describe: () => "Undo the last timeline change",
      execute: async ({ project: name }) => summary(await methods.undo(name)),
    }),
    defineCommand({
      id: "timeline.redo",
      title: "Redo Timeline Change",
      category,
      description: "Redoes the last undone timeline change.",
      approval: "agent",
      args: z.object({ project }),
      describe: () => "Redo the last undone timeline change",
      execute: async ({ project: name }) => summary(await methods.redo(name)),
    }),
  ];
};
