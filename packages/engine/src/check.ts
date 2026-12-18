import { existsSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import {
  type Diagnostic,
  FollowSchema,
  isBinding,
  isFollow,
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
    project.scriptCues,
  );
  project.resolved = resolved;
  diagnostics.push(...found);

  const skipped = project.workspace.modulesSkipped;
  const report = (
    path: string,
    message: string,
    severity: Diagnostic["severity"] = "error",
  ) => diagnostics.push({ severity, file, path, message });

  /** One use of a module: it exists, it is the right kind, and its params fit its schema. */
  const followed = new Set<string>();
  const checkUse = (
    moduleId: string,
    params: Record<string, unknown>,
    kinds: string[],
    path: string,
    paramsPath: string,
  ) => {
    const module = project.modules.get(moduleId);
    if (!module) {
      if (skipped) return;
      const fitting = [...project.modules.values()]
        .filter((m) => kinds.includes(m.kind))
        .map((m) => m.id)
        .sort();
      report(
        `${path}.module`,
        `There is no module "${moduleId}". ${kinds.join(" or ")} modules: ${fitting.join(", ") || "none"}.`,
      );
      return;
    }
    if (!kinds.includes(module.kind)) {
      report(
        `${path}.module`,
        `"${moduleId}" is a ${module.kind} module; here it must be ${kinds.join(" or ")}.`,
      );
      return;
    }
    const shape = module.params.shape as Record<string, z.ZodType>;
    for (const [name, value] of Object.entries(params)) {
      const field = shape[name];
      const at = `${paramsPath}.${name}`;
      if (!field) {
        report(
          at,
          `"${moduleId}" has no param "${name}". Params: ${Object.keys(shape).join(", ") || "none"}.`,
        );
        continue;
      }
      if (isFollow(value)) {
        followed.add(name);
        const shape = FollowSchema.safeParse(value);
        if (!shape.success) {
          report(
            at,
            `A param that follows cues is { "follow": "cues", "transition"?, "lead"?, "ease"?, "initial"? }: ${firstIssue(shape)}`,
          );
          continue;
        }
        if (value.initial !== undefined) {
          const problem = firstIssue(field.safeParse(value.initial));
          if (problem) report(`${at}.initial`, problem);
        }
        for (const c of resolved.cues) {
          if (!(name in c.cue)) continue;
          const problem = firstIssue(field.safeParse(c.cue[name]));
          if (problem)
            report(
              at,
              `Marker "${c.id}" cues ${name} = ${JSON.stringify(c.cue[name])}, which "${moduleId}" does not accept: ${problem}`,
            );
        }
        continue;
      }
      if (isBinding(value)) continue;
      if (isKeyframes(value)) {
        value.keyframes.forEach((k, i) => {
          const problem = firstIssue(field.safeParse(k.value));
          if (problem) report(`${at}.keyframes[${i}].value`, problem);
        });
        continue;
      }
      const problem = firstIssue(field.safeParse(value));
      if (problem) report(at, problem);
    }
    const literal = Object.fromEntries(
      Object.entries(params).filter(
        ([, v]) => !isKeyframes(v) && !isBinding(v) && !isFollow(v),
      ),
    );
    const parsed = module.definition.assets
      ? module.params.safeParse(literal)
      : undefined;
    if (parsed?.success) {
      for (const src of module.definition.assets?.(parsed.data as never) ??
        []) {
        if (!src || /^[a-z]+:/i.test(src)) continue;
        const found = isAbsolute(src)
          ? existsSync(src)
          : existsSync(join(project.dir, src)) ||
            existsSync(join(project.workspace.root, src));
        if (!found)
          report(
            paramsPath,
            `"${src}" does not exist in the project (${project.name}/) or the workspace, so "${moduleId}" draws nothing.`,
            "warning",
          );
      }
    }
    for (const [name, field] of Object.entries(shape)) {
      if (!(name in params) && !field.safeParse(undefined).success)
        report(paramsPath, `"${moduleId}" needs the param "${name}".`);
    }
  };

  timeline.tracks.forEach((track, ti) => {
    track.clips.forEach((clip, ci) => {
      const path = `tracks[${ti}].clips[${ci}]`;
      checkUse(
        clip.module,
        clip.params ?? {},
        // An effect as a clip filters every track below it (an adjustment clip).
        ["visual", "generator", "effect"],
        path,
        `${path}.params`,
      );
      clip.effects?.forEach((effect, ei) => {
        checkUse(
          effect.module,
          effect.params ?? {},
          ["effect"],
          `${path}.effects[${ei}]`,
          `${path}.effects[${ei}].params`,
        );
      });
      if (clip.transition) {
        checkUse(
          clip.transition.module,
          clip.transition.params ?? {},
          ["transition"],
          `${path}.transition`,
          `${path}.transition.params`,
        );
      }
    });
  });
  if (!skipped) {
    const own = new Map((timeline.markers ?? []).map((m, i) => [m.id, i]));
    for (const c of resolved.cues) {
      const unused = Object.keys(c.cue).filter((k) => !followed.has(k));
      if (!unused.length) continue;
      const i = own.get(c.id);
      diagnostics.push({
        severity: "warning",
        file:
          i === undefined
            ? relative(
                project.workspace.root,
                join(project.dir, project.file?.script ?? "script.md"),
              )
            : file,
        path: i === undefined ? undefined : `markers[${i}].cue`,
        message: `Marker "${c.id}" cues ${unused.join(", ")}, but no clip follows ${unused.length > 1 ? "them" : "it"}. Make a param follow cues: { "follow": "cues" }.`,
      });
    }
  }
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
        "Workspace code modules were not run (the workspace is not trusted), so clips using them were not checked. HTML modules were, without their scripts.",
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
