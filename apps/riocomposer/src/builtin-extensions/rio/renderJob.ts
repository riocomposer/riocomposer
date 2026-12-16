import type { LoadedProject } from "@riocomposer/engine";
import type { Timeline } from "@riocomposer/timeline";
import type { RenderProject, ScriptMarkerView } from "./protocol";

/** The script's markers with their spoken times and cues. */
export const scriptMarkersOf = (project: LoadedProject): ScriptMarkerView[] =>
  (project.script?.markers ?? []).map((m) => ({
    id: m.id,
    word: project.script?.words[m.wordIndex]?.text ?? "",
    time: project.scriptMarkers[m.id],
    ...(m.cue ? { cue: m.cue } : {}),
  }));

/** What the render page needs to draw a project; `timeline` overrides the one on disk (the editor's last good one). */
export const renderProjectOf = (
  project: LoadedProject,
  timeline: Timeline | undefined = project.timeline,
): RenderProject => {
  if (!project.file || !timeline)
    throw new Error(
      `"${project.name}" cannot be rendered: its project or timeline file is missing or broken. Run rio check.`,
    );
  return {
    name: project.name,
    dir: project.dir,
    root: project.workspace.root,
    file: project.file,
    timeline,
    scriptMarkers: scriptMarkersOf(project),
    modules: [...project.modules.values()]
      .filter((m) => m.code !== undefined)
      .map((m) => ({ id: m.id, code: m.code as string })),
  };
};

/** Where a project's video goes unless told otherwise: `<project>/renders/<name>.mp4`. */
export const defaultVideoPath = (project: LoadedProject): string =>
  `${project.dir}/renders/${project.name}.mp4`;
