import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import {
  BUILTIN_MODULES,
  type Diagnostic,
  htmlModuleWarnings,
  MODULE_KINDS,
  type ModuleDefinition,
  parseHtmlModule,
  TRANSFORM_PARAMS,
  z,
} from "@riocomposer/timeline";
import { build, type Plugin } from "esbuild";

export type ModuleSource = "builtin" | "workspace" | "project" | "composition";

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
  /** An HTML module's page (ADR 0028). */
  html?: { path: string; source: string };
};

export type ModuleSet = {
  modules: Map<string, ModuleInfo>;
  diagnostics: Diagnostic[];
};

const MODULE_FILE = /\.(ts|tsx|js|mjs)$/;
const HTML_FILE = /\.html?$/;

export const toInfo = (
  id: string,
  def: ModuleDefinition,
  source: ModuleSource,
  file?: string,
  code?: string,
  html?: ModuleInfo["html"],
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
  html,
  paramsJsonSchema: z.toJSONSchema(def.params, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>,
});

/** A project's composition as a module a clip can place (ADR 0033): it draws its timeline, placed with the transform params. */
export const compositionModule = (id: string, file: string): ModuleInfo =>
  toInfo(
    id,
    {
      kind: "visual",
      title: id,
      description: `A composition (${file}): its own timeline, drawn as one clip. The clip's "beats" says when it reaches each of its beats.`,
      params: z.object(TRANSFORM_PARAMS),
    },
    "composition",
    file,
  );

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

/**
 * The module files under `dir`: code files and `.html` pages. A folder with an
 * `index.html` is one HTML module, and its other files are its own.
 */
const findModuleFiles = async (dir: string): Promise<string[]> => {
  const exists = await stat(dir).catch(() => undefined);
  if (!exists?.isDirectory()) return [];
  const entries = await readdir(dir, { recursive: true, withFileTypes: true });
  const files = entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name));
  const pageDirs = files
    .filter((f) => /^index\.html?$/i.test(f.split(sep).pop() ?? ""))
    .map(dirname)
    .filter((d) => d !== dir);
  const insidePage = (file: string) =>
    pageDirs.some((d) => file.startsWith(d + sep));
  return files
    .filter((file) => {
      const name = file.split(sep).pop() ?? "";
      if (insidePage(file))
        return /^index\.html?$/i.test(name) && pageDirs.includes(dirname(file));
      if (HTML_FILE.test(name)) return true;
      return (
        MODULE_FILE.test(name) &&
        !name.endsWith(".d.ts") &&
        !/\.test\./.test(name)
      );
    })
    .sort();
};

/** A module's id: its path in `modules/` without the extension, or an HTML module folder's path. */
const moduleId = (dir: string, file: string): string => {
  const rel = relative(dir, file).split(sep);
  const name = rel[rel.length - 1] ?? "";
  if (rel.length > 1 && /^index\.html?$/i.test(name)) rel.pop();
  else
    rel[rel.length - 1] = name.replace(MODULE_FILE, "").replace(HTML_FILE, "");
  return rel.join("/");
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

/**
 * Loads every module file under `dir`. A broken one is reported; the others
 * still load. Code modules run only with `runCode` (a trusted workspace);
 * HTML modules always load, and their scripts run only with `runCode`.
 */
export const loadModuleDir = async (
  dir: string,
  source: ModuleSource,
  root: string,
  options: { runCode: boolean } = { runCode: true },
): Promise<ModuleSet> => {
  const modules = new Map<string, ModuleInfo>();
  const diagnostics: Diagnostic[] = [];
  for (const file of await findModuleFiles(dir)) {
    const id = moduleId(dir, file);
    const rel = relative(root, file);
    if (modules.has(id)) {
      diagnostics.push({
        severity: "warning",
        file: rel,
        message: `Two modules are named "${id}"; this one is used. Rename one of them.`,
      });
    }
    if (HTML_FILE.test(file)) {
      const page = await readFile(file, "utf8");
      const parsed = parseHtmlModule(id, page, file, options.runCode);
      modules.set(
        id,
        toInfo(id, parsed.definition, source, rel, undefined, {
          path: file,
          source: page,
        }),
      );
      for (const message of parsed.problems)
        diagnostics.push({
          severity: "error",
          file: rel,
          message: `Module "${id}": ${message}`,
        });
      for (const message of htmlModuleWarnings(page))
        diagnostics.push({
          severity: "warning",
          file: rel,
          message: `Module "${id}": ${message}`,
        });
      if (parsed.hasScripts && !options.runCode)
        diagnostics.push({
          severity: "info",
          file: rel,
          message: `Module "${id}" has scripts, which run only once the workspace is trusted; until then it is drawn without them.`,
        });
      continue;
    }
    if (!options.runCode) continue;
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
