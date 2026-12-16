import { readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import {
  BUILTIN_MODULES,
  type Diagnostic,
  MODULE_KINDS,
  type ModuleDefinition,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";
import { build, type Plugin } from "esbuild";

export type ModuleSource = "builtin" | "workspace" | "project";

export type ModuleInfo = {
  id: string;
  kind: ModuleDefinition["kind"];
  title: string;
  description?: string;
  source: ModuleSource;
  /** The module's file, relative to the workspace. */
  file?: string;
  params: z.ZodObject;
  paramsJsonSchema: Record<string, unknown>;
  definition: ModuleDefinition;
  /** The bundled module (ES module source), for loading it in the renderer. Built-ins have none. */
  code?: string;
};

export type ModuleSet = {
  modules: Map<string, ModuleInfo>;
  diagnostics: Diagnostic[];
};

const MODULE_FILE = /\.(ts|tsx|js|mjs)$/;

const toInfo = (
  id: string,
  def: ModuleDefinition,
  source: ModuleSource,
  file?: string,
  code?: string,
): ModuleInfo => ({
  id,
  kind: def.kind,
  title: def.title,
  description: def.description,
  source,
  file,
  params: def.params,
  definition: def,
  code,
  paramsJsonSchema: z.toJSONSchema(def.params, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>,
});

export const builtinModules = (): Map<string, ModuleInfo> =>
  new Map(
    Object.entries(BUILTIN_MODULES).map(([id, def]) => [
      id,
      toInfo(id, def as ModuleDefinition, "builtin"),
    ]),
  );

/** The values behind `import { defineModule, z, TRANSFORM_PARAMS } from "rio"`; a renderer sets the same global before importing a module. */
export const RIO_GLOBAL = "__rio";

/** `import { defineModule, z } from "rio"` inside a module resolves to Rio's own copies, wherever it runs. */
const rioImport: Plugin = {
  name: "rio",
  setup(b) {
    b.onResolve({ filter: /^rio$/ }, () => ({ path: "rio", namespace: "rio" }));
    b.onLoad({ filter: /.*/, namespace: "rio" }, () => ({
      contents:
        "const rio = globalThis.__rio; export const z = rio.z; export const TRANSFORM_PARAMS = rio.TRANSFORM_PARAMS; export const defineModule = (d) => d;",
      loader: "js",
    }));
  },
};

const findModuleFiles = async (dir: string): Promise<string[]> => {
  const exists = await stat(dir).catch(() => undefined);
  if (!exists?.isDirectory()) return [];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  return entries
    .filter(
      (e) =>
        e.isFile() &&
        MODULE_FILE.test(e.name) &&
        !e.name.endsWith(".d.ts") &&
        !/\.test\./.test(e.name),
    )
    .map((e) => join(e.parentPath, e.name))
    .sort();
};

const isDefinition = (value: unknown): value is ModuleDefinition =>
  typeof value === "object" &&
  value !== null &&
  MODULE_KINDS.includes((value as ModuleDefinition).kind) &&
  typeof (value as ModuleDefinition).title === "string" &&
  (value as ModuleDefinition).params instanceof z.ZodObject;

/** Bundles and runs one module file; workspace code runs, so callers check trust first. */
export const loadModuleFile = async (
  file: string,
): Promise<{ definition: ModuleDefinition; code: string }> => {
  (globalThis as { __rio?: unknown }).__rio = { z, TRANSFORM_PARAMS };
  const result = await build({
    entryPoints: [file],
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    logLevel: "silent",
    plugins: [rioImport],
  });
  const code = result.outputFiles[0]?.text ?? "";
  const loaded = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
  if (!isDefinition(loaded.default)) {
    throw new Error(
      'Its default export is not a module: export default defineModule({ kind, title, params: z.object({...}) }) with `import { defineModule, z } from "rio"`.',
    );
  }
  return { definition: loaded.default, code };
};

/** Loads every module file under `dir`. A broken one is reported; the others still load. */
export const loadModuleDir = async (
  dir: string,
  source: ModuleSource,
  root: string,
): Promise<ModuleSet> => {
  const modules = new Map<string, ModuleInfo>();
  const diagnostics: Diagnostic[] = [];
  for (const file of await findModuleFiles(dir)) {
    const id = relative(dir, file)
      .replace(MODULE_FILE, "")
      .split(sep)
      .join("/");
    const rel = relative(root, file);
    try {
      const { definition, code } = await loadModuleFile(file);
      modules.set(id, toInfo(id, definition, source, rel, code));
    } catch (error) {
      const message = (
        error as { errors?: { text: string; location?: { line: number } }[] }
      ).errors?.[0];
      diagnostics.push({
        severity: "error",
        file: rel,
        path: message?.location ? `line ${message.location.line}` : undefined,
        message: `Module "${id}" did not load: ${message?.text ?? (error as Error).message}`,
      });
    }
  }
  return { modules, diagnostics };
};
