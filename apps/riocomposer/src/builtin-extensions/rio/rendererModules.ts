import type { UiContext } from "@riocomposer/sdk";
import { BUILTIN_MODULES, type ModuleDefinition } from "@riocomposer/timeline";
import { useEffect, useState } from "react";
import { loadModule, moduleVersion, pictureLoader } from "./moduleLoading";
import type { ModuleCode } from "./protocol";

const loaded = new Map<string, { version: string; def: ModuleDefinition }>();

export type ProjectModules = {
  lookup: (id: string) => ModuleDefinition | undefined;
  /** Every module id the project can use. */
  ids: string[];
  version: string;
};

/** The modules a project's clips can draw with: the built-ins plus the workspace's and project's own. */
export const useProjectModules = (
  ctx: UiContext,
  project: string | undefined,
  _revision: unknown,
): ProjectModules => {
  const [modules, setModules] = useState<ProjectModules>({
    lookup: (id) => BUILTIN_MODULES[id],
    ids: Object.keys(BUILTIN_MODULES),
    version: "builtin",
  });
  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    const loading = async () => {
      const codes = await ctx.host
        .call<ModuleCode[]>("moduleCode", project)
        .catch(() => [] as ModuleCode[]);
      const own = new Map<string, ModuleDefinition>();
      for (const module of codes) {
        const { id } = module;
        const version = moduleVersion(module);
        const cached = loaded.get(`${project}/${id}`);
        if (cached?.version === version) {
          own.set(id, cached.def);
          continue;
        }
        try {
          const def = await loadModule(module);
          loaded.set(`${project}/${id}`, { version, def });
          own.set(id, def);
        } catch (error) {
          console.error(`Module "${id}" did not load in the viewport`, error);
        }
      }
      if (cancelled) return;
      const version = codes
        .map(
          (c) =>
            `${c.id}:${moduleVersion(c)}:${loaded.get(`${project}/${c.id}`)?.version === moduleVersion(c)}`,
        )
        .join("|");
      setModules((current) =>
        current.version === version
          ? current
          : {
              lookup: (id) => own.get(id) ?? BUILTIN_MODULES[id],
              ids: [
                ...new Set([...Object.keys(BUILTIN_MODULES), ...own.keys()]),
              ],
              version,
            },
      );
    };
    void ctx.activity.track("loading modules", loading());
    return () => {
      cancelled = true;
    };
  }, [ctx, project]);
  return modules;
};

/** Loads a project picture for the viewport's compositor. */
export const assetLoader = (ctx: UiContext, dir: string, root: string) =>
  pictureLoader(
    async (path) => (await ctx.fs.describe(path).catch(() => undefined))?.url,
    dir,
    root,
  );
