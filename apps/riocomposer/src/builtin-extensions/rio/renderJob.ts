import type { LoadedProject, ModuleInfo } from "@riocomposer/engine";
import type { Timeline } from "@riocomposer/timeline";
import type { ModuleCode, RenderProject, ScriptMarkerView } from "./protocol";

/** The project's own modules as the renderer loads them; HTML pages run their scripts only in a trusted workspace. */
export const moduleCodesOf = (project: LoadedProject): ModuleCode[] =>
  [...project.modules.values()].flatMap((m: ModuleInfo): ModuleCode[] =>
    m.html
      ? [
          {
            id: m.id,
            html: { ...m.html, scripts: !project.workspace.modulesSkipped },
          },
        ]
      : m.code !== undefined
        ? [{ id: m.id, code: m.code }]
        : [],
  );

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
  compositions: Record<string, Timeline> = Object.fromEntries(
    [...project.compositions.values()].flatMap((c) =>
      c.timeline ? [[c.id, c.timeline]] : [],
    ),
  ),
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
    compositions,
    scriptMarkers: scriptMarkersOf(project),
    modules: moduleCodesOf(project),
  };
};

/** Where a project's video goes unless told otherwise: `<project>/renders/<name>.mp4`. */
export const defaultVideoPath = (project: LoadedProject): string =>
  `${project.dir}/renders/${project.name}.mp4`;
