import type { Disposable, UiContext } from "@riocomposer/sdk";
import { z } from "zod";
import { editorState } from "./editorState";
import type { RioHostMethods } from "./protocol";

type Call = <K extends keyof RioHostMethods>(
  method: K,
  ...args: Parameters<RioHostMethods[K]>
) => Promise<ReturnType<RioHostMethods[K]>>;

/**
 * Rio's commands that need the screen: the playhead, playback, selection and
 * the ones that ask the person with a dialog. Its data commands run in the
 * host half (`hostCommands.ts`, ADR 0030).
 */
export const registerRioCommands = (
  ctx: UiContext,
  call: Call,
): Disposable[] => {
  const category = "Rio";
  return [
    ctx.commands.register({
      id: "rio.seek",
      title: "Go To Time",
      category,
      hidden: true,
      description:
        "Moves the playhead to a time in seconds (snapped to a frame); the viewport shows that frame.",
      args: z.object({ time: z.number().min(0) }),
      execute: ({ time }) => {
        editorState.seek(time);
        return { time: editorState.get().time };
      },
    }),
    ctx.commands.register({
      id: "rio.zoomTimeline",
      title: "Zoom Timeline to Fit",
      category,
      description:
        'Zooms the timeline: "fit" (the default) shows the whole project, a number is pixels per second.',
      args: z.object({
        zoom: z.union([z.literal("fit"), z.number().positive()]).optional(),
      }),
      execute: ({ zoom }) =>
        editorState.setZoom(typeof zoom === "number" ? zoom : undefined),
    }),
    ctx.commands.register({
      id: "timeline.showKeyframes",
      title: "Show Keyframes",
      category,
      description:
        "Opens or closes the keyframe rows of a track on the timeline, or of every track when no track is given. Omit open to toggle.",
      args: z.object({
        track: z.string().optional().describe("A track id."),
        open: z.boolean().optional(),
      }),
      execute: async ({ track, open }) => {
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
    ctx.commands.register({
      id: "rio.selectClip",
      title: "Select Clip",
      category,
      hidden: true,
      description:
        "Selects a clip so the inspector shows it; omit clipId to clear the selection.",
      args: z.object({ clipId: z.string().optional() }),
      execute: ({ clipId }) => editorState.select(clipId),
    }),
    ctx.commands.register({
      id: "rio.editorState",
      title: "Editor State",
      category,
      hidden: true,
      description:
        "The playhead (seconds), whether it is playing, and the selected clip.",
      execute: () => {
        const { project, time, playing, selected, duration, namesWidth } =
          editorState.get();
        return { project, time, playing, selected, duration, namesWidth };
      },
    }),
    ctx.commands.register({
      id: "rio.openWorkspace",
      title: "Open Workspace…",
      category,
      description:
        "Opens a Rio workspace folder (one holding rio.workspace.json).",
      args: z.object({
        path: z.string().optional().describe("The folder; asks when omitted."),
      }),
      execute: async (args) => {
        const path =
          args.path ??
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
      args: z.object({
        path: z.string().optional(),
        name: z.string().optional(),
      }),
      describe: (args) =>
        `Create a Rio workspace at ${args.path ?? "a folder you choose"}`,
      execute: async (args) => {
        const path =
          args.path ??
          (await ctx.dialogs.pickPath({
            kind: "folder",
            title: "Folder for the new workspace",
          }));
        if (!path) return undefined;
        const state = await call("create", path, args.name);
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
      args: z.object({
        name: z.string().optional().describe("Letters, digits, - and _."),
        width: z.number().int().positive().optional(),
        height: z.number().int().positive().optional(),
        fps: z.number().positive().optional(),
      }),
      describe: (args) => `Create the project "${args.name ?? "…"}"`,
      execute: async ({ name: given, ...options }) => {
        const name =
          given ??
          (await ctx.dialogs.input("Project name", {
            placeholder: "my-explainer",
          }));
        if (!name) return undefined;
        await call("newProject", name, options);
        return { created: name };
      },
    }),
    ctx.commands.register({
      id: "rio.newComposition",
      title: "New Composition…",
      category,
      description:
        'Creates an empty composition (timelines/<name>.rio.json) in a project and opens it in the editor. Build it with the timeline commands, mark beats with timeline.setMarker ("beat": true), then place it in another timeline with a clip whose module is its name.',
      approval: "agent",
      args: z.object({
        project: z
          .string()
          .optional()
          .describe("The project; the selected one when omitted."),
        name: z
          .string()
          .regex(/^[A-Za-z0-9_-]+$/, "Use letters, digits, - and _.")
          .optional()
          .describe("Its id, also its file name."),
      }),
      describe: (args) => `Create the composition "${args.name ?? "…"}"`,
      execute: async ({ project, name: given }) => {
        const name =
          given ??
          (await ctx.dialogs.input("Composition name", {
            placeholder: "cement-chart",
          }));
        if (!name) return undefined;
        const view = await call("newComposition", project, name);
        return { project: view.name, open: view.composition };
      },
    }),
    ctx.commands.register({
      id: "rio.selectProject",
      title: "Select Project…",
      category,
      description: "Shows a project in the Rio view.",
      args: z.object({ name: z.string().optional() }),
      execute: async (args) => {
        let name = args.name;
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
  ];
};
