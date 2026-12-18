import {
  type ModuleDefinition,
  parseHtmlModule,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";
import { HTML_CLIP_QUERY, toFileUrl } from "../../common/fileUrl";
import type { ModuleCode } from "./protocol";

/** Runs a workspace module's bundled code in this page, as the engine ran it in Node. */
export const importModule = async (code: string): Promise<ModuleDefinition> => {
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

/**
 * Loads a project picture for the compositor: relative to the project first,
 * then the workspace. `urlOf` gives a path's URL, or undefined if it does not exist.
 */
export const pictureLoader =
  (
    urlOf: (path: string) => Promise<string | undefined>,
    dir: string,
    root: string,
  ) =>
  async (src: string): Promise<ImageBitmap | undefined> => {
    const candidates = src.startsWith("/")
      ? [src]
      : [`${dir}/${src}`, `${root}/${src}`];
    for (const path of candidates) {
      const url = await urlOf(path);
      if (!url) continue;
      const img = new Image();
      // The file protocol is another origin; without CORS the picture would taint every layer it is drawn into.
      img.crossOrigin = "anonymous";
      img.src = url;
      try {
        await img.decode();
      } catch {
        continue;
      }
      if (img.naturalWidth) return await createImageBitmap(img);
      // An SVG without a size of its own is drawn the size of a frame.
      return await createImageBitmap(img, {
        resizeWidth: 1920,
        resizeHeight: 1080,
      });
    }
    return undefined;
  };

const hash = (text: string): string => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

/** What a module draws with in this page: its bundled code run, or its HTML page by URL (versioned, so an edit reloads it). */
export const loadModule = async (
  module: ModuleCode,
): Promise<ModuleDefinition> => {
  if (module.html) {
    const { path, source, scripts } = module.html;
    return parseHtmlModule(
      module.id,
      source,
      `${toFileUrl(path)}?${HTML_CLIP_QUERY}=${hash(source)}`,
      scripts,
    ).definition;
  }
  if (module.code === undefined)
    throw new Error(`Module "${module.id}" has no code.`);
  return importModule(module.code);
};

/** Identifies a module's content, to know when it changed. */
export const moduleVersion = (module: ModuleCode): string =>
  module.html
    ? `html:${module.html.scripts}:${hash(module.html.source)}`
    : `code:${hash(module.code ?? "")}`;
