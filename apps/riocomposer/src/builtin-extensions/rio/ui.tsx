import { defineUiExtension } from "@riocomposer/sdk";
import {
  Clapperboard,
  FolderTree,
  GanttChart,
  MonitorPlay,
  SlidersHorizontal,
} from "lucide-react";
import { CompositionsWidget } from "./CompositionsWidget";
import { registerRioCommands } from "./commands";
import { InspectorWidget } from "./InspectorWidget";
import type { RioHostMethods, RioState } from "./protocol";
import {
  ExportStatus,
  PlayheadStatus,
  ProblemsStatus,
  WorkspaceStatus,
} from "./StatusItems";
import { TimelineWidget } from "./TimelineWidget";
import { ViewportWidget } from "./ViewportWidget";
import { WorkspaceWidget } from "./WorkspaceWidget";

const AGENT_PROMPT = `The user is working in Rio, an AI video editor, on the workspace {{workspace}}.

A workspace holds projects (projects/<name>/) that share modules/, assets/ and skills/. A project is text: project.rio.json (size, fps), timelines/main.rio.json (tracks of clips; the first track is at the back), and script.md (the narration, with markers right after words: Brazil{#brazil}).

A clip is { id, module, start, duration, params }. A time is seconds or an anchor { "at": "marker:<id>" | "clip:<id>.start" | "clip:<id>.end", "offset"?: seconds }; anchor to narration markers so timing follows the words when the script changes. A param is a value, { "keyframes": [{ "t", "value", "ease"? }] } (t is seconds from the clip start, or an anchor) or { "bind": "clip.progress", "map"?: { "to": [a, b] } }, or { "follow": "cues" }.

Beats are markers with cues. A marker can carry a cue, e.g. { "id": "uk", "at": 9.2, "cue": { "focus": "GB" } } in the timeline, or Brazil{#brazil focus=BR} in script.md (on the spoken word). A param written { "follow": "cues", "transition"?: seconds, "initial"?: value } takes each cue's value for its name, in time order, arriving on the cue. To add a beat, add a marker with a cue; do not add keyframes.

A project's timelines/ folder holds its main timeline and its compositions: a composition (timelines/<id>.rio.json) is a timeline built once and placed as one clip with "module": "<id>", so a long video is assembled from pieces (a chart, a title card, a scene). Its markers with "beat": true are beats: placed, it plays at normal speed up to a beat, holds there, and goes on when the placing clip's "beats" says, e.g. "beats": { "india": { "at": "marker:india" } } (seconds from the clip's start, or an anchor; usually a script word). Build what happens after a beat by anchoring its clips to the beat marker. Beats with no time are played through. rio.compositions lists them; rio.openComposition shows one in the editor, and the timeline.* commands change the open one unless given "composition". rio.newComposition makes one.

An effect module used as a clip is an adjustment clip: while it lasts it filters every track below it (timeline.addAdjustment; "grade" with saturation 0 is black and white, and its params can follow cues). A clip's "transition" is how it arrives over the clip before it on its track (timeline.setTransition), and its "effects" are shader passes on that clip alone.

Change timelines with the timeline.* commands (each is undoable), or by editing the files; Rio checks every edit. Look before and after: rio.timeline shows a project as text (with "at", what is on screen at that second), rio.listModules shows modules and their params, rio.check lists every problem, and rio.look shows you frames as the export draws them, so look at what you made before saying it is done. Fix every error you cause. rio.exportVideo writes the MP4 (to <project>/renders/ by default).`;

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
      defaultPart: "left",
      order: 0,
      actions: [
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
      ],
      component: WorkspaceWidget,
    });
    ctx.widgets.register({
      id: "rio.compositions",
      title: "Compositions",
      description:
        "The selected project's main timeline and compositions: click one to edit it, drag one onto the timeline to place it",
      icon: Clapperboard,
      defaultPart: "left",
      order: 10,
      actions: [
        {
          command: "rio.newComposition",
          title: "New Composition…",
          icon: "plus",
        },
      ],
      component: CompositionsWidget,
    });
    ctx.widgets.register({
      id: "rio.timeline",
      title: "Timeline",
      description: "The selected project's tracks, clips, markers and problems",
      icon: GanttChart,
      defaultPart: "bottom",
      actions: [
        {
          command: "timeline.addAdjustment",
          title: "Add Adjustment Clip (grades everything below it)",
          icon: "blend",
        },
        {
          command: "timeline.addMarker",
          title: "Add a marker at the playhead",
          icon: "flag",
        },
        {
          command: "timeline.addMarker",
          args: { beat: true },
          title:
            "Add a beat at the playhead (a composition holds there until the clip placing it says when)",
          icon: "skip-forward",
        },
        {
          command: "rio.zoomTimeline",
          title: "Zoom to fit",
          icon: "chevrons-left-right",
        },
        { command: "timeline.undo", title: "Undo", icon: "undo-2" },
        { command: "timeline.redo", title: "Redo", icon: "redo-2" },
      ],
      component: TimelineWidget,
    });
    ctx.widgets.register({
      id: "rio.viewport",
      title: "Viewport",
      description:
        "The frame at the playhead, with play, pause and frame steps",
      icon: MonitorPlay,
      defaultPart: "center",
      actions: [
        {
          command: "rio.togglePlay",
          title: "Play / Pause (space)",
          icon: "play",
        },
        {
          command: "rio.exportVideo",
          title: "Export Video",
          icon: "download",
        },
      ],
      component: ViewportWidget,
    });
    ctx.widgets.register({
      id: "rio.inspector",
      title: "Inspector",
      description: "The selected clip's timing and params",
      icon: SlidersHorizontal,
      defaultPart: "right",
      order: 200,
      component: InspectorWidget,
    });
    ctx.prompts.register({
      id: "rio.workspace",
      title: "Rio workspace",
      description:
        "What the agent knows about Rio while the Rio view is showing.",
      area: "Views",
      runtime: "in-app",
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
    ctx.statusBar.register({
      id: "rio.workspace",
      alignment: "left",
      priority: 0,
      component: WorkspaceStatus,
    });
    ctx.statusBar.register({
      id: "rio.problems",
      alignment: "left",
      priority: 10,
      component: ProblemsStatus,
    });
    ctx.statusBar.register({
      id: "rio.export",
      alignment: "left",
      priority: 20,
      component: ExportStatus,
    });
    ctx.statusBar.register({
      id: "rio.playhead",
      alignment: "right",
      priority: 0,
      component: PlayheadStatus,
    });
    const rioPrompt = {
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
    };
    for (const widget of [
      "rio.workspace",
      "rio.compositions",
      "rio.viewport",
      "rio.timeline",
      "rio.inspector",
    ])
      ctx.agentPrompts.pinToWidget(widget, rioPrompt);
    return registerRioCommands(ctx, call);
  },
});
