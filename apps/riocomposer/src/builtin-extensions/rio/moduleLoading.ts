import {
  type ModuleDefinition,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";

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
