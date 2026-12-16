import type { UiContext } from "@riocomposer/sdk";
import {
  BUILTIN_MODULES,
  type ModuleDefinition,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";
import { useEffect, useState } from "react";
import type { ModuleCode } from "./protocol";

const loaded = new Map<string, { code: string; def: ModuleDefinition }>();

/** Runs a workspace module's bundled code in this page, as the engine ran it in Node. */
const importModule = async (code: string): Promise<ModuleDefinition> => {
  (globalThis as { __rio?: unknown }).__rio = { z, TRANSFORM_PARAMS };
  const url = URL.createObjectURL(
    new Blob([code], { type: "text/javascript" }),
  );
  try {
    return (await import(/* @vite-ignore */ url)).default as ModuleDefinition;
  } finally {
    URL.revokeObjectURL(url);
  }
};

export type ProjectModules = {
  lookup: (id: string) => ModuleDefinition | undefined;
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
    version: "builtin",
  });
  useEffect(() => {
    if (!project) return;
    let cancelled = false;
    void (async () => {
      const codes = await ctx.host
        .call<ModuleCode[]>("moduleCode", project)
        .catch(() => [] as ModuleCode[]);
      const own = new Map<string, ModuleDefinition>();
      for (const { id, code } of codes) {
        const cached = loaded.get(`${project}/${id}`);
        if (cached?.code === code) {
          own.set(id, cached.def);
          continue;
        }
        try {
          const def = await importModule(code);
          loaded.set(`${project}/${id}`, { code, def });
          own.set(id, def);
        } catch (error) {
          console.error(`Module "${id}" did not load in the viewport`, error);
        }
      }
      if (cancelled) return;
      const version = codes
        .map(
          (c) =>
            `${c.id}:${c.code.length}:${loaded.get(`${project}/${c.id}`)?.code === c.code}`,
        )
        .join("|");
      setModules((current) =>
        current.version === version
          ? current
          : { lookup: (id) => own.get(id) ?? BUILTIN_MODULES[id], version },
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [ctx, project]);
  return modules;
};

/** Loads a project picture for the compositor: relative to the project first, then the workspace. */
export const assetLoader =
  (ctx: UiContext, dir: string, root: string) => async (src: string) => {
    const candidates = src.startsWith("/")
      ? [src]
      : [`${dir}/${src}`, `${root}/${src}`];
    for (const path of candidates) {
      const file = await ctx.fs.describe(path).catch(() => undefined);
      if (!file) continue;
      const img = new Image();
      img.src = file.url;
      try {
        await img.decode();
        if (img.naturalWidth) return await createImageBitmap(img);
        // An SVG without a size of its own is drawn the size of a frame.
        return await createImageBitmap(img, {
          resizeWidth: 1920,
          resizeHeight: 1080,
        });
      } catch {
        return undefined;
      }
    }
    return undefined;
  };
