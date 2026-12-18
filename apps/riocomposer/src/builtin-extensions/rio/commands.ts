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
    ctx.commands.register<{ track?: string; open?: boolean }, unknown>({
      id: "timeline.showKeyframes",
      title: "Show Keyframes",
      category,
      description:
        "Opens or closes the keyframe rows of a track on the timeline, or of every track when no track is given. Omit open to toggle.",
      args: {
        type: "object",
        properties: {
          track: { type: "string", description: "A track id." },
          open: { type: "boolean" },
        },
      },
      execute: async ({ track, open } = {}) => {
        const view = await call("project", undefined);
        const tracks = track
          ? [track]
          : (view.timeline?.tracks ?? []).map((t) => t.id);
        const all = !track && open === undefined;
        editorState.showKeyframes(
          tracks,
          all
            ? !tracks.every((t) => editorState.get().openTracks.includes(t))
            : open,
        );
        return { openTracks: editorState.get().openTracks };
      },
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
    ctx.commands.register<
      {
        project?: string;
        module?: string;
        at?: number;
        duration?: number;
        params?: Record<string, unknown>;
      },
      unknown
    >({
      id: "timeline.addAdjustment",
      title: "Add Adjustment Clip at Playhead",
      category,
      description:
        'Adds an adjustment clip: an effect module (default "grade") that filters every track below it while it lasts. It goes on the front track, at the playhead or "at", for "duration" seconds (default 3); a new "adjust" track is made if the front track has a clip there. Returns its id.',
      approval: "agent",
      args: {
        type: "object",
        properties: {
          project: PROJECT,
          module: { type: "string", description: "An effect module." },
          at: { type: "number", minimum: 0 },
          duration: { type: "number", exclusiveMinimum: 0 },
          params: { type: "object" },
        },
      },
      describe: (a) =>
        `Add a ${a?.module ?? "grade"} adjustment at ${Number((a?.at ?? editorState.get().time).toFixed(2))}s`,
      execute: async (args = {}) => {
        const view = await call("project", args.project);
        const at = args.at ?? editorState.get().time;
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
          await ctx.commands.execute("timeline.addTrack", {
            project: view.name,
            track: { id: trackId, name: "adjust" },
          });
        }
        await ctx.commands.execute("timeline.insertClip", {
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
    ctx.commands.register<
      { project?: string; path?: string; from?: number; to?: number },
      unknown
    >({
      id: "rio.exportVideo",
      title: "Export Video",
      category,
      description:
        "Renders a project to an MP4 with the viewport's compositor, by default to <project>/renders/<name>.mp4 (a path is relative to the workspace). Waits until the file is written and returns its path. One export runs at a time.",
      approval: "agent",
      args: {
        type: "object",
        properties: {
          project: PROJECT,
          path: { type: "string", description: "Where to write the MP4." },
          from: { type: "number", minimum: 0, description: "Seconds." },
          to: { type: "number", minimum: 0, description: "Seconds." },
        },
      },
      describe: (a) =>
        `Export ${a?.project ?? "the selected project"} to ${a?.path ?? "its renders folder"}`,
      execute: async (args = {}) => {
        const { project, ...options } = args;
        const result = await call("exportVideo", project, options);
        ctx.notify(
          `Exported ${result.frames} frames in ${result.seconds.toFixed(1)} s: ${result.path}`,
        );
        return result;
      },
    }),
    ctx.commands.register({
      id: "rio.cancelExport",
      title: "Cancel Export",
      category,
      description: "Stops the export that is running; nothing is written.",
      execute: async () => {
        await call("cancelExport");
      },
    }),
    ctx.commands.register<
      { project?: string; at?: number; path?: string },
      unknown
    >({
      id: "rio.snapshot",
      title: "Save Frame as PNG",
      category,
      description:
        "Writes the frame at a time (default: the playhead) as a PNG, by default to <project>/renders/<name>-<time>.png (a path is relative to the workspace). To look at frames yourself, use the rio_look tool instead.",
      approval: "agent",
      args: {
        type: "object",
        properties: {
          project: PROJECT,
          at: { type: "number", minimum: 0, description: "Seconds." },
          path: { type: "string" },
        },
      },
      describe: (a) =>
        `Save the frame at ${Number((a?.at ?? editorState.get().time).toFixed(2))}s as a PNG`,
      execute: async (args = {}) => {
        const view = await call("project", args.project);
        const at = args.at ?? editorState.get().time;
        const path =
          args.path ??
          `${view.dir}/renders/${view.name}-${at.toFixed(2).replace(".", "_")}s.png`;
        const result = await call("snapshot", view.name, [at], { path });
        const written = result.frames[0]?.path;
        if (written) ctx.notify(`Saved ${written}`);
        return { path: written, warnings: result.warnings };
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
    op<{
      project?: string;
      trackId: string;
      name?: string | null;
      hidden?: boolean;
    }>(
      "timeline.updateTrack",
      "Update Track",
      "Renames a track (name null removes the name) or hides it: a hidden track is not drawn, in the viewport or in renders.",
      {
        trackId: { type: "string" },
        name: { type: ["string", "null"] },
        hidden: { type: "boolean" },
      },
      ["trackId"],
      (a) => ({
        op: "updateTrack",
        trackId: a.trackId,
        changes: {
          ...(a.name !== undefined ? { name: a.name } : {}),
          ...(a.hidden !== undefined ? { hidden: a.hidden } : {}),
        },
      }),
      (a) =>
        a.hidden !== undefined
          ? `${a.hidden ? "Hide" : "Show"} track "${a.trackId}"`
          : `Rename track "${a.trackId}"`,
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
      "Moves, retimes or re-modules a clip, moves it to another track, or sets its transition or effects.",
      {
        clipId: { type: "string" },
        changes: {
          type: "object",
          properties: {
            start: parts.time,
            duration: { type: "number" },
            module: { type: "string" },
            transition: {
              anyOf: [parts.transition, { type: "null" }],
              description: "null removes it.",
            },
            effects: {
              anyOf: [{ type: "array", items: parts.effect }, { type: "null" }],
              description: "Shader passes on the clip; null removes them.",
            },
            trackId: { type: "string" },
            index: { type: "number" },
          },
        },
      },
      ["clipId", "changes"],
      (a) => ({ op: "updateClip", clipId: a.clipId, changes: a.changes }),
      (a) => `Change clip "${a.clipId}": ${JSON.stringify(a.changes)}`,
    ),
    op<{
      project?: string;
      clipId: string;
      module?: string;
      duration?: number;
      params?: Record<string, unknown>;
    }>(
      "timeline.setTransition",
      "Set Transition",
      'How a clip arrives over the clip before it on its track: a transition module ("crossfade", "wipe", "slide", or a workspace one) lasting "duration" seconds from the clip\'s start. Omit module to remove it.',
      {
        clipId: { type: "string" },
        module: { type: "string" },
        duration: { type: "number", exclusiveMinimum: 0 },
        params: { type: "object" },
      },
      ["clipId"],
      (a) => ({
        op: "updateClip",
        clipId: a.clipId,
        changes: {
          transition: a.module
            ? {
                module: a.module,
                duration: a.duration ?? 0.5,
                ...(a.params ? { params: a.params as never } : {}),
              }
            : null,
        },
      }),
      (a) =>
        a.module
          ? `Give clip "${a.clipId}" a ${a.duration ?? 0.5}s ${a.module}`
          : `Remove the transition of clip "${a.clipId}"`,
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
