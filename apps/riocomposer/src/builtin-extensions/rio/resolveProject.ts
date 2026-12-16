import { type ResolvedTimeline, resolveTimeline } from "@riocomposer/timeline";
import type { ProjectView } from "./protocol";

/** When everything in the project happens, with the script's markers and their cues. */
export const resolveProject = (
  project: Pick<ProjectView, "timeline" | "scriptMarkers">,
): ResolvedTimeline | undefined => {
  if (!project.timeline) return undefined;
  const times: Record<string, number> = {};
  const cues: Record<string, Record<string, unknown>> = {};
  for (const m of project.scriptMarkers) {
    if (m.time !== undefined) times[m.id] = m.time;
    if (m.cue) cues[m.id] = m.cue;
  }
  return resolveTimeline(project.timeline, times, undefined, cues);
};
