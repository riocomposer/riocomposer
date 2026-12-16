import type { Disposable, UiContext } from "@riocomposer/sdk";
import { partJsonSchemas, type TimelineOp } from "@riocomposer/timeline";
import { editorState } from "./editorState";
import type { ProjectView, RioHostMethods } from "./protocol";

type Call = <K extends keyof RioHostMethods>(
  method: K,
  ...args: Parameters<RioHostMethods[K]>
) => Promise<ReturnType<RioHostMethods[K]>>;

const PROJECT = {
  type: "string",
  description: "The project; the selected one when omitted.",
};

const summary = (view: ProjectView) => ({
  project: view.name,
  problems: view.diagnostics
    .filter((d) => d.severity !== "info")
    .map((d) => `${d.severity}: ${d.path ?? d.file ?? ""} ${d.message}`),
  canUndo: view.canUndo,
});

/** Every Rio capability as a command, so the palette, the toolbar and the agent all use the same ones. */
export const registerRioCommands = (
  ctx: UiContext,
  call: Call,
): Disposable[] => {
  const parts = partJsonSchemas();
  const category = "Rio";

  const op = <A extends { project?: string }>(
    id: string,
    title: string,
    description: string,
    properties: Record<string, unknown>,
    required: string[],
    toOp: (args: A) => TimelineOp,
    describe: (args: A) => string,
  ) =>
    ctx.commands.register<A, unknown>({
      id,
      title,
      category,
      hidden: true,
      description,
      approval: "agent",
      args: {
        type: "object",
        properties: { project: PROJECT, ...properties },
        required,
      },
      describe,
      execute: async (args) =>
        summary(await call("apply", args.project, toOp(args), describe(args))),
    });

  return [
    ctx.commands.register<{ time: number }, unknown>({
      id: "rio.seek",
      title: "Go To Time",
      category,
      hidden: true,
      description:
        "Moves the playhead to a time in seconds (snapped to a frame); the viewport shows that frame.",
      args: {
        type: "object",
        properties: { time: { type: "number", minimum: 0 } },
        required: ["time"],
      },
      execute: ({ time }) => {
        editorState.seek(time);
        return { time: editorState.get().time };
      },
    }),
    ctx.commands.register<{ zoom?: number | "fit" }, unknown>({
      id: "rio.zoomTimeline",
      title: "Zoom Timeline to Fit",
      category,
      description:
        'Zooms the timeline: "fit" (the default) shows the whole project, a number is pixels per second.',
      args: {
        type: "object",
        properties: {
          zoom: {
            oneOf: [{ const: "fit" }, { type: "number", exclusiveMinimum: 0 }],
          },
        },
      },
      execute: ({ zoom } = {}) =>
        editorState.setZoom(typeof zoom === "number" ? zoom : undefined),
    }),
    ctx.commands.register<
      { project?: string; at?: number; cue?: Record<string, unknown> },
      unknown
    >({
      id: "timeline.addMarker",
      title: "Add Marker at Playhead",
      category,
      description:
        'Adds a timeline marker named m1, m2… at the playhead (or at "at", in seconds), optionally with a cue. Returns its id.',
      approval: "agent",
      args: {
        type: "object",
        properties: {
          project: PROJECT,
          at: { type: "number", minimum: 0 },
          cue: { type: "object", description: 'e.g. { "focus": "GB" }' },
        },
      },
      describe: (a) =>
        `Add a marker at ${Number((a?.at ?? editorState.get().time).toFixed(2))}s`,
      execute: async (args = {}) => {
        const view = await call("project", args.project);
        let n = (view.timeline?.markers?.length ?? 0) + 1;
        while (view.markers[`m${n}`] !== undefined) n++;
        const marker = {
          id: `m${n}`,
          at: args.at ?? editorState.get().time,
          ...(args.cue ? { cue: args.cue } : {}),
        };
        await ctx.commands.execute("timeline.setMarker", {
          project: view.name,
          marker,
        });
        return { markerId: marker.id };
      },
    }),
    ctx.commands.register({
      id: "rio.play",
      title: "Play",
      category,
      description: "Plays the selected project from the playhead.",
      execute: () => editorState.play(),
    }),
    ctx.commands.register({
      id: "rio.pause",
      title: "Pause",
      category,
      description: "Pauses playback.",
      execute: () => editorState.pause(),
    }),
    ctx.commands.register({
      id: "rio.togglePlay",
      title: "Play / Pause",
      category,
      description: "Plays or pauses the selected project.",
      execute: () => editorState.toggle(),
    }),
    ctx.commands.register<{ clipId?: string }, unknown>({
      id: "rio.selectClip",
      title: "Select Clip",
      category,
      hidden: true,
      description:
        "Selects a clip so the inspector shows it; omit clipId to clear the selection.",
      args: { type: "object", properties: { clipId: { type: "string" } } },
      execute: ({ clipId } = {}) => editorState.select(clipId),
    }),
    ctx.commands.register({
      id: "rio.editorState",
      title: "Editor State",
      category,
      hidden: true,
      description:
        "The playhead (seconds), whether it is playing, and the selected clip.",
      execute: () => {
        const { project, time, playing, selected, duration } =
          editorState.get();
        return { project, time, playing, selected, duration };
      },
    }),
    ctx.commands.register({
      id: "rio.openWorkspace",
      title: "Open Workspace…",
      category,
      description:
        "Opens a Rio workspace folder (one holding rio.workspace.json).",
      args: {
        type: "object",
        properties: {
          path: {
            type: "string",
            description: "The folder; asks when omitted.",
          },
        },
      },
      execute: async (args?: { path?: string }) => {
        const path =
          args?.path ??
          (await ctx.dialogs.pickPath({
            kind: "folder",
            title: "Open a Rio workspace",
          }));
        if (!path) return undefined;
        const state = await call("open", path);
        return {
          workspace: state.name,
          root: state.root,
          projects: state.projects.map((p) => p.name),
        };
      },
    }),
    ctx.commands.register({
      id: "rio.newWorkspace",
      title: "New Workspace…",
      category,
      description:
        "Creates a Rio workspace in a folder (modules/, assets/, skills/, projects/) and opens it.",
      approval: "agent",
      args: {
        type: "object",
        properties: { path: { type: "string" }, name: { type: "string" } },
      },
      describe: (args: { path?: string; name?: string }) =>
        `Create a Rio workspace at ${args.path ?? "a folder you choose"}`,
      execute: async (args?: { path?: string; name?: string }) => {
        const path =
          args?.path ??
          (await ctx.dialogs.pickPath({
            kind: "folder",
            title: "Folder for the new workspace",
          }));
        if (!path) return undefined;
        const state = await call("create", path, args?.name);
        return { workspace: state.name, root: state.root };
      },
    }),
    ctx.commands.register({
      id: "rio.newProject",
      title: "New Project…",
      category,
      description:
        "Creates a project in the open workspace with a starter timeline and script.",
      approval: "agent",
      args: {
        type: "object",
        properties: {
          name: { type: "string", description: "Letters, digits, - and _." },
          width: { type: "number" },
          height: { type: "number" },
          fps: { type: "number" },
        },
      },
      describe: (args: { name?: string }) =>
        `Create the project "${args.name ?? "…"}"`,
      execute: async (args?: {
        name?: string;
        width?: number;
        height?: number;
        fps?: number;
      }) => {
        const name =
          args?.name ??
          (await ctx.dialogs.input("Project name", {
            placeholder: "my-explainer",
          }));
        if (!name) return undefined;
        const { name: _, ...options } = args ?? {};
        await call("newProject", name, options);
        return { created: name };
      },
    }),
    ctx.commands.register({
      id: "rio.selectProject",
      title: "Select Project…",
      category,
      description: "Shows a project in the Rio view.",
      args: { type: "object", properties: { name: { type: "string" } } },
      execute: async (args?: { name?: string }) => {
        let name = args?.name;
        if (!name) {
          const state = await call("state");
          name = await ctx.dialogs.select(
            "Project",
            state.projects.map((p) => p.name),
          );
        }
        if (name) await call("select", name);
        return name;
      },
    }),
    ctx.commands.register({
      id: "rio.trustWorkspace",
      title: "Trust This Workspace",
      category,
      description:
        "Lets the open workspace's own module code (modules/*.ts) run, so its modules load and clips using them are checked.",
      approval: "agent",
      describe: () => "Trust this workspace and run its module code",
      execute: async () => (await call("trust")).trusted,
    }),
    ctx.commands.register({
      id: "rio.workspaceSummary",
      title: "Workspace Summary",
      category,
      hidden: true,
      description:
        "The open workspace: its folder, whether it is trusted, its projects with their error counts, and the selected project.",
      execute: async () => {
        const { recent: _, ...state } = await call("state");
        return state;
      },
    }),
    ctx.commands.register({
      id: "rio.check",
      title: "Check Workspace",
      category,
      description:
        "Every problem in the workspace's files, with the file and the path inside it. Same as `rio check`.",
      execute: async () => {
        const result = await call("check");
        const all = [
          ...result.diagnostics,
          ...result.projects.flatMap((p) => p.diagnostics),
        ];
        const errors = all.filter((d) => d.severity === "error").length;
        ctx.notify(
          errors
            ? `${errors} problem${errors > 1 ? "s" : ""} found`
            : "No problems found",
          errors ? "error" : "info",
        );
        return result;
      },
    }),
    ctx.commands.register({
      id: "rio.timeline",
      title: "Show Timeline as Text",
      category,
      hidden: true,
      description:
        "A project's timeline as text: tracks, clips with resolved times, markers, problems. With `at`, what is on screen at that second and every param's value.",
      args: {
        type: "object",
        properties: {
          project: PROJECT,
          at: { type: "number", description: "Seconds." },
        },
      },
      execute: async (args?: { project?: string; at?: number }) =>
        call("timelineText", args?.project, args?.at),
    }),
    ctx.commands.register({
      id: "rio.listModules",
      title: "List Modules",
      category,
      hidden: true,
      description:
        "The modules a project's clips can use (built in, the workspace's and the project's own), each with the JSON Schema of its params.",
      args: { type: "object", properties: { project: PROJECT } },
      execute: async (args?: { project?: string }) =>
        call("modules", args?.project),
    }),
    op<{
      project?: string;
      track: { id: string; name?: string };
      index?: number;
    }>(
      "timeline.addTrack",
      "Add Track",
      "Adds a track. The first track is drawn at the back.",
      {
        track: parts.track,
        index: {
          type: "number",
          description: "Where it goes; the end (front) when omitted.",
        },
      },
      ["track"],
      (a) => ({ op: "addTrack", track: a.track, index: a.index }),
      (a) => `Add track "${a.track?.id}"`,
    ),
    op<{ project?: string; trackId: string }>(
      "timeline.removeTrack",
      "Remove Track",
      "Removes a track and its clips.",
      { trackId: { type: "string" } },
      ["trackId"],
      (a) => ({ op: "removeTrack", trackId: a.trackId }),
      (a) => `Remove track "${a.trackId}" and its clips`,
    ),
    op<{ project?: string; trackId: string; clip: never; index?: number }>(
      "timeline.insertClip",
      "Insert Clip",
      "Adds a clip to a track. See rio.listModules for modules and their params.",
      {
        trackId: { type: "string" },
        clip: parts.clip,
        index: { type: "number" },
      },
      ["trackId", "clip"],
      (a) => ({
        op: "insertClip",
        trackId: a.trackId,
        clip: a.clip,
        index: a.index,
      }),
      (a) =>
        `Add clip "${(a.clip as { id?: string } | undefined)?.id}" to track "${a.trackId}"`,
    ),
    op<{ project?: string; clipId: string; changes: never }>(
      "timeline.updateClip",
      "Update Clip",
      "Moves, retimes or re-modules a clip, or moves it to another track.",
      {
        clipId: { type: "string" },
        changes: {
          type: "object",
          properties: {
            start: parts.time,
            duration: { type: "number" },
            module: { type: "string" },
            trackId: { type: "string" },
            index: { type: "number" },
          },
        },
      },
      ["clipId", "changes"],
      (a) => ({ op: "updateClip", clipId: a.clipId, changes: a.changes }),
      (a) => `Change clip "${a.clipId}": ${JSON.stringify(a.changes)}`,
    ),
    op<{ project?: string; clipId: string }>(
      "timeline.removeClip",
      "Remove Clip",
      "Removes a clip.",
      { clipId: { type: "string" } },
      ["clipId"],
      (a) => ({ op: "removeClip", clipId: a.clipId }),
      (a) => `Remove clip "${a.clipId}"`,
    ),
    op<{ project?: string; clipId: string; name: string; value?: unknown }>(
      "timeline.setParam",
      "Set Param",
      'Sets one param of a clip: a value, { "keyframes": [{ "t", "value", "ease"? }] } (t is seconds from the clip start, or an anchor such as { "at": "marker:brazil", "offset": -0.4 }), or { "bind": "clip.progress", "map"?: { "to": [a, b] } }. Omit value to remove the param.',
      { clipId: { type: "string" }, name: { type: "string" }, value: {} },
      ["clipId", "name"],
      (a) => ({
        op: "setParam",
        clipId: a.clipId,
        name: a.name,
        value: a.value,
      }),
      (a) =>
        a.value === undefined
          ? `Remove "${a.name}" from clip "${a.clipId}"`
          : `Set "${a.name}" of clip "${a.clipId}" to ${JSON.stringify(a.value).slice(0, 80)}`,
    ),
    op<{ project?: string; marker: never }>(
      "timeline.setMarker",
      "Set Marker",
      'Adds or moves a timeline marker (a beat, a cut, a plain time). A marker may carry a cue, e.g. { "focus": "GB" }, for params that follow cues. Narration markers live in script.md as Word{#id} or Word{#id focus=GB}.',
      { marker: parts.marker },
      ["marker"],
      (a) => ({ op: "setMarker", marker: a.marker }),
      (a) => `Set marker "${(a.marker as { id?: string } | undefined)?.id}"`,
    ),
    op<{ project?: string; markerId: string }>(
      "timeline.removeMarker",
      "Remove Marker",
      "Removes a timeline marker.",
      { markerId: { type: "string" } },
      ["markerId"],
      (a) => ({ op: "removeMarker", markerId: a.markerId }),
      (a) => `Remove marker "${a.markerId}"`,
    ),
    ctx.commands.register({
      id: "timeline.undo",
      title: "Undo Timeline Change",
      category,
      description:
        "Undoes the last change to a project's timeline, including edits made to the file outside Rio.",
      approval: "agent",
      args: { type: "object", properties: { project: PROJECT } },
      describe: () => "Undo the last timeline change",
      execute: async (args?: { project?: string }) =>
        summary(await call("undo", args?.project)),
    }),
    ctx.commands.register({
      id: "timeline.redo",
      title: "Redo Timeline Change",
      category,
      description: "Redoes the last undone timeline change.",
      approval: "agent",
      args: { type: "object", properties: { project: PROJECT } },
      describe: () => "Redo the last undone timeline change",
      execute: async (args?: { project?: string }) =>
        summary(await call("redo", args?.project)),
    }),
  ];
};
