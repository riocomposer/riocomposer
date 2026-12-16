import {
  type Diagnostic,
  isBinding,
  isKeyframes,
  validateTimeline,
} from "@riocomposer/timeline";
import type { z } from "zod";
import {
  type LoadedProject,
  type LoadedWorkspace,
  loadProject,
} from "./workspace";

const firstIssue = (result: z.ZodSafeParseResult<unknown>) =>
  result.success ? undefined : (result.error.issues[0]?.message ?? "invalid");

/** Everything wrong with a project: its files, its timeline, and each clip's module and params. */
export const checkProject = (project: LoadedProject): Diagnostic[] => {
  const diagnostics = [...project.diagnostics];
  const { timeline, timelinePath: file } = project;
  if (!timeline) return diagnostics;

  const { resolved, diagnostics: found } = validateTimeline(
    timeline,
    project.scriptMarkers,
    file,
  );
  project.resolved = resolved;
  diagnostics.push(...found);

  const skipped = project.workspace.modulesSkipped;
  timeline.tracks.forEach((track, ti) => {
    track.clips.forEach((clip, ci) => {
      const path = `tracks[${ti}].clips[${ci}]`;
      const module = project.modules.get(clip.module);
      if (!module) {
        if (skipped) return;
        diagnostics.push({
          severity: "error",
          file,
          path: `${path}.module`,
          message: `There is no module "${clip.module}". Modules: ${[...project.modules.keys()].sort().join(", ")}.`,
        });
        return;
      }
      const shape = module.params.shape as Record<string, z.ZodType>;
      const params = clip.params ?? {};
      for (const [name, value] of Object.entries(params)) {
        const field = shape[name];
        const at = `${path}.params.${name}`;
        if (!field) {
          diagnostics.push({
            severity: "error",
            file,
            path: at,
            message: `"${clip.module}" has no param "${name}". Params: ${Object.keys(shape).join(", ")}.`,
          });
          continue;
        }
        if (isBinding(value)) continue;
        if (isKeyframes(value)) {
          value.keyframes.forEach((k, i) => {
            const problem = firstIssue(field.safeParse(k.value));
            if (problem)
              diagnostics.push({
                severity: "error",
                file,
                path: `${at}.keyframes[${i}].value`,
                message: problem,
              });
          });
          continue;
        }
        const problem = firstIssue(field.safeParse(value));
        if (problem)
          diagnostics.push({
            severity: "error",
            file,
            path: at,
            message: problem,
          });
      }
      for (const [name, field] of Object.entries(shape)) {
        if (!(name in params) && !field.safeParse(undefined).success) {
          diagnostics.push({
            severity: "error",
            file,
            path: `${path}.params`,
            message: `"${clip.module}" needs the param "${name}".`,
          });
        }
      }
    });
  });
  return diagnostics;
};

export type WorkspaceCheck = {
  diagnostics: Diagnostic[];
  projects: { name: string; diagnostics: Diagnostic[] }[];
};

export const checkWorkspace = async (
  workspace: LoadedWorkspace,
  only?: string,
): Promise<WorkspaceCheck> => {
  const diagnostics = [...workspace.diagnostics];
  if (workspace.modulesSkipped) {
    diagnostics.push({
      severity: "info",
      message:
        "Workspace modules were not run (the workspace is not trusted), so clips using them were not checked.",
    });
  }
  const projects = [];
  for (const name of only ? [only] : workspace.projects) {
    projects.push({
      name,
      diagnostics: checkProject(await loadProject(workspace, name)),
    });
  }
  return { diagnostics, projects };
};
