import type { Timeline } from "@riocomposer/timeline";
import {
  type Clip,
  type Composition,
  compositionOf,
  evaluateParams,
  type ModuleDefinition,
  type ResolvedTimeline,
  resolveTimeline,
} from "@riocomposer/timeline";
import type { ProjectView } from "./protocol";

const resolvedCompositions = new WeakMap<Timeline, Composition>();

/** Compositions by id, resolved once per timeline object, for evaluating timelines that place them (ADR 0033). */
export const compositionsFrom = (
  timelines: Record<string, Timeline | undefined>,
): Record<string, Composition> =>
  Object.fromEntries(
    Object.entries(timelines).flatMap(([id, timeline]) => {
      if (!timeline) return [];
      let composition = resolvedCompositions.get(timeline);
      if (!composition) {
        composition = compositionOf(timeline, id);
        resolvedCompositions.set(timeline, composition);
      }
      return [[id, composition]];
    }),
  );

/** The compositions of a project view, by id. */
export const viewCompositions = (
  view: Pick<ProjectView, "compositions">,
): Record<string, Composition> =>
  compositionsFrom(
    Object.fromEntries(view.compositions.map((c) => [c.id, c.timeline])),
  );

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

/** The values the form shows: literals as written, animated params as they are at the playhead. */
export const evaluateAt = (
  project: Pick<ProjectView, "timeline" | "scriptMarkers">,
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
