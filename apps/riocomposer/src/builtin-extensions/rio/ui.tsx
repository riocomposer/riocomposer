import { defineUiExtension } from "@riocomposer/sdk";
import {
  Clapperboard,
  FolderTree,
  GanttChart,
  MonitorPlay,
  SlidersHorizontal,
} from "lucide-react";
import { registerRioCommands } from "./commands";
import { InspectorWidget } from "./InspectorWidget";
import type { RioHostMethods, RioState } from "./protocol";
import { TimelineWidget } from "./TimelineWidget";
import { ViewportWidget } from "./ViewportWidget";
import { WorkspaceWidget } from "./WorkspaceWidget";

const VIEW = "rio.workspace";

const AGENT_PROMPT = `The user is working in Rio, an AI video editor, on the workspace {{workspace}}.

A workspace holds projects (projects/<name>/) that share modules/, assets/ and skills/. A project is text: project.rio.json (size, fps), timelines/main.rio.json (tracks of clips; the first track is at the back), and script.md (the narration, with markers right after words: Brazil{#brazil}).

A clip is { id, module, start, duration, params }. A time is seconds or an anchor { "at": "marker:<id>" | "clip:<id>.start" | "clip:<id>.end", "offset"?: seconds }; anchor to narration markers so timing follows the words when the script changes. A param is a value, { "keyframes": [{ "t", "value", "ease"? }] } (t is seconds from the clip start, or an anchor) or { "bind": "clip.progress", "map"?: { "to": [a, b] } }, or { "follow": "cues" }.

Beats are markers with cues. A marker can carry a cue, e.g. { "id": "uk", "at": 9.2, "cue": { "focus": "GB" } } in the timeline, or Brazil{#brazil focus=BR} in script.md (on the spoken word). A param written { "follow": "cues", "transition"?: seconds, "initial"?: value } takes each cue's value for its name, in time order, arriving on the cue. To add a beat, add a marker with a cue; do not add keyframes.

Change timelines with the timeline.* commands (each is undoable), or by editing the files; Rio checks every edit. Look before and after: rio.timeline shows a project as text (with "at", what is on screen at that second), rio.listModules shows modules and their params, rio.check lists every problem. Fix every error you cause.`;

export default defineUiExtension({
  activate(ctx) {
    const call = (<K extends keyof RioHostMethods>(
      method: K,
      ...args: Parameters<RioHostMethods[K]>
    ) => ctx.host.call(method, ...args)) as Parameters<
      typeof registerRioCommands
    >[1];

    ctx.widgets.register({
      id: "rio.workspace",
      title: "Workspace",
      description: "The open Rio workspace and its projects",
      icon: FolderTree,
      component: WorkspaceWidget,
    });
    ctx.widgets.register({
      id: "rio.timeline",
      title: "Timeline",
      description: "The selected project's tracks, clips, markers and problems",
      icon: GanttChart,
      component: TimelineWidget,
    });
    ctx.widgets.register({
      id: "rio.viewport",
      title: "Viewport",
      description:
        "The frame at the playhead, with play, pause and frame steps",
      icon: MonitorPlay,
      component: ViewportWidget,
    });
    ctx.widgets.register({
      id: "rio.inspector",
      title: "Inspector",
      description: "The selected clip's timing and params",
      icon: SlidersHorizontal,
      component: InspectorWidget,
    });
    ctx.views.register({
      id: VIEW,
      title: "Rio",
      description: "Workspaces, projects and their timelines",
      icon: Clapperboard,
      order: 1,
      layout: {
        split: "row",
        sizes: [1, 5],
        children: [
          { widget: "rio.workspace" },
          {
            split: "column",
            sizes: [3, 2],
            children: [
              {
                split: "row",
                sizes: [3, 1.3],
                children: [
                  { widget: "rio.viewport" },
                  { widget: "rio.inspector" },
                ],
              },
              { widget: "rio.timeline" },
            ],
          },
        ],
      },
      toolbar: [
        {
          command: "rio.openWorkspace",
          title: "Open Workspace…",
          icon: "folder-open",
        },
        {
          command: "rio.newProject",
          title: "New Project…",
          icon: "folder-plus",
        },
        { command: "rio.check", title: "Check Workspace", icon: "list-checks" },
        { command: "rio.togglePlay", title: "Play / Pause", icon: "play" },
      ],
    });
    ctx.prompts.register({
      id: "rio.workspace",
      title: "Rio workspace",
      description:
        "What the agent knows about Rio while the Rio view is showing.",
      area: "Views",
      runtime: "pi",
      placement: "system",
      variables: [
        {
          name: "workspace",
          description:
            "The open workspace's folder, or a note that none is open.",
        },
      ],
      template: AGENT_PROMPT,
    });
    ctx.agentPrompts.pinToView(VIEW, {
      id: "rio.workspace",
      label: "Rio",
      promptId: "rio.workspace",
      values: async () => {
        const state = await ctx.host.call<RioState>("state");
        return {
          workspace: state.root
            ? `${state.name} (${state.root})`
            : "none yet (ask the user to open or create one)",
        };
      },
    });
    return registerRioCommands(ctx, call);
  },
});
