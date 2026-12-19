import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import {
  type Composition,
  CURRENT_FORMAT,
  type Cue,
  compositionOf,
  type Diagnostic,
  type ParsedScript,
  type ProjectFile,
  parseFile,
  parseScript,
  type ResolvedTimeline,
  resolveScriptMarkers,
  type TimedWord,
  TimedWordsSchema,
  type Timeline,
  type WorkspaceFile,
} from "@riocomposer/timeline";
import {
  builtinModules,
  compositionModule,
  loadModuleDir,
  type ModuleInfo,
} from "./modules";

export const WORKSPACE_FILE = "rio.workspace.json";
export const PROJECT_FILE = "project.rio.json";

export type LoadOptions = {
  /** Run the workspace's own module code. False in an untrusted workspace: modules are then not checked. */
  runModules: boolean;
};

export type LoadedWorkspace = {
  root: string;
  file?: WorkspaceFile;
  projects: string[];
  /** Built-in and workspace modules; a project's own modules are added in `loadProject`. */
  modules: Map<string, ModuleInfo>;
  modulesSkipped: boolean;
  diagnostics: Diagnostic[];
  options: LoadOptions;
};

/** The id the editor and the commands use for a project's main timeline (ADR 0033). */
export const MAIN = "main";

const COMPOSITION_FILE = /\.rio\.json$/;
const COMPOSITION_ID = /^[A-Za-z0-9_-]+$/;

/** A composition: a timeline in the project's `timelines/` other than the main one, placed by clips as a module. */
export type LoadedComposition = {
  id: string;
  /** Its file, relative to the workspace. */
  path: string;
  timeline?: Timeline;
  /** Made by a newer Rio: read it, never write it. */
  newer: boolean;
};

export type LoadedProject = {
  workspace: LoadedWorkspace;
  name: string;
  dir: string;
  file?: ProjectFile;
  /** The main timeline's path, relative to the workspace. */
  timelinePath?: string;
  timeline?: Timeline;
  /** True when the timeline was made by a newer Rio: it must not be written. */
  timelineNewer: boolean;
  script?: ParsedScript;
  words?: TimedWord[];
  /** Markers from the script, with their spoken times. */
  scriptMarkers: Record<string, number>;
  /** Cues written on script markers (`Brazil{focus=BR}`), by marker id. */
  scriptCues: Record<string, Cue>;
  modules: Map<string, ModuleInfo>;
  /** The project's compositions by id, in name order; the main timeline is not one. */
  compositions: Map<string, LoadedComposition>;
  diagnostics: Diagnostic[];
  resolved?: ResolvedTimeline;
};

const exists = async (path: string) =>
  (await stat(path).catch(() => undefined)) !== undefined;

const readText = (path: string) =>
  readFile(path, "utf8").catch(() => undefined);

/** The workspace folder holding `start`, found by walking up to `rio.workspace.json`. */
export const findWorkspaceRoot = async (
  start: string,
): Promise<string | undefined> => {
  let dir = resolve(start);
  for (;;) {
    if (await exists(join(dir, WORKSPACE_FILE))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
};

export const listProjects = async (root: string): Promise<string[]> => {
  const dir = join(root, "projects");
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const names: string[] = [];
  for (const entry of entries) {
    if (
      entry.isDirectory() &&
      (await exists(join(dir, entry.name, PROJECT_FILE)))
    )
      names.push(entry.name);
  }
  return names.sort();
};

export const loadWorkspace = async (
  root: string,
  options: LoadOptions,
): Promise<LoadedWorkspace> => {
  const diagnostics: Diagnostic[] = [];
  const text = await readText(join(root, WORKSPACE_FILE));
  let file: WorkspaceFile | undefined;
  if (text === undefined) {
    diagnostics.push({
      severity: "error",
      file: WORKSPACE_FILE,
      message: "This folder is not a Rio workspace (no rio.workspace.json).",
    });
  } else {
    const parsed = parseFile("workspace", text, WORKSPACE_FILE);
    file = parsed.value;
    diagnostics.push(...parsed.diagnostics);
  }
  const modules = builtinModules();
  const loaded = await loadModuleDir(join(root, "modules"), "workspace", root, {
    runCode: options.runModules,
  });
  for (const [id, info] of loaded.modules) modules.set(id, info);
  diagnostics.push(...loaded.diagnostics);
  return {
    root,
    file,
    projects: await listProjects(root),
    modules,
    modulesSkipped: !options.runModules,
    diagnostics,
    options,
  };
};

export const loadProject = async (
  workspace: LoadedWorkspace,
  name: string,
  previousMarkers: Record<string, number> = {},
): Promise<LoadedProject> => {
  const { root } = workspace;
  const dir = join(root, "projects", name);
  const rel = (path: string) => relative(root, path);
  const diagnostics: Diagnostic[] = [];
  const project: LoadedProject = {
    workspace,
    name,
    dir,
    timelineNewer: false,
    scriptMarkers: {},
    scriptCues: {},
    modules: new Map(workspace.modules),
    compositions: new Map(),
    diagnostics,
  };

  const projectPath = join(dir, PROJECT_FILE);
  const text = await readText(projectPath);
  if (text === undefined) {
    diagnostics.push({
      severity: "error",
      file: rel(projectPath),
      message: `There is no project "${name}".`,
    });
    return project;
  }
  const parsed = parseFile("project", text, rel(projectPath));
  diagnostics.push(...parsed.diagnostics);
  project.file = parsed.value;
  if (!project.file) return project;

  const own = await loadModuleDir(join(dir, "modules"), "project", root, {
    runCode: workspace.options.runModules,
  });
  for (const [id, info] of own.modules) project.modules.set(id, info);
  diagnostics.push(...own.diagnostics);

  const timelinePath = join(dir, project.file.timeline);
  project.timelinePath = rel(timelinePath);
  const timelineText = await readText(timelinePath);
  if (timelineText === undefined) {
    diagnostics.push({
      severity: "error",
      file: rel(projectPath),
      path: "timeline",
      message: `The timeline file ${project.file.timeline} does not exist.`,
    });
  } else {
    const t = parseFile("timeline", timelineText, project.timelinePath);
    diagnostics.push(...t.diagnostics);
    project.timeline = t.value;
    project.timelineNewer = t.newer;
  }

  await loadCompositions(project, timelinePath);

  if (project.file.script) {
    const scriptPath = join(dir, project.file.script);
    const md = await readText(scriptPath);
    if (md === undefined) {
      diagnostics.push({
        severity: "error",
        file: rel(projectPath),
        path: "script",
        message: `The script ${project.file.script} does not exist.`,
      });
    } else {
      project.script = parseScript(md, rel(scriptPath));
      diagnostics.push(...project.script.diagnostics);
    }
  }
  if (project.file.words) {
    const wordsPath = join(dir, project.file.words);
    const wordsText = await readText(wordsPath);
    if (wordsText !== undefined) {
      try {
        const words = TimedWordsSchema.safeParse(JSON.parse(wordsText));
        if (words.success) project.words = words.data;
        else
          diagnostics.push({
            severity: "error",
            file: rel(wordsPath),
            message: `Timed words must be [{ "text", "start", "end" }]: ${words.error.issues[0]?.message}`,
          });
      } catch (error) {
        diagnostics.push({
          severity: "error",
          file: rel(wordsPath),
          message: `Not valid JSON: ${(error as Error).message}`,
        });
      }
    }
  }
  if (project.script) {
    const markers = resolveScriptMarkers(
      project.script,
      project.words,
      previousMarkers,
      project.script.diagnostics[0]?.file ??
        rel(join(dir, project.file.script ?? "")),
    );
    project.scriptMarkers = markers.times;
    project.scriptCues = Object.fromEntries(
      project.script.markers.flatMap((m) => (m.cue ? [[m.id, m.cue]] : [])),
    );
    diagnostics.push(...markers.diagnostics);
  }
  return project;
};

/** Reads the compositions in the project's `timelines/` folder and offers each as a module. */
const loadCompositions = async (
  project: LoadedProject,
  mainPath: string,
): Promise<void> => {
  const { root } = project.workspace;
  const dir = join(project.dir, "timelines");
  const names = (await readdir(dir).catch(() => [] as string[]))
    .filter((n) => COMPOSITION_FILE.test(n))
    .sort();
  for (const name of names) {
    const path = join(dir, name);
    if (resolve(path) === resolve(mainPath)) continue;
    const id = name.replace(COMPOSITION_FILE, "");
    const file = relative(root, path);
    if (!COMPOSITION_ID.test(id) || id === MAIN) {
      project.diagnostics.push({
        severity: "error",
        file,
        message: `"${id}" cannot be a composition's name: use letters, digits, - and _${id === MAIN ? ', and not "main", which is the main timeline' : ""}.`,
      });
      continue;
    }
    const text = await readText(path);
    const parsed =
      text === undefined ? undefined : parseFile("timeline", text, file);
    project.diagnostics.push(...(parsed?.diagnostics ?? []));
    project.compositions.set(id, {
      id,
      path: file,
      timeline: parsed?.value,
      newer: parsed?.newer ?? false,
    });
    const shadowed = project.modules.get(id);
    if (shadowed)
      project.diagnostics.push({
        severity: "error",
        file,
        message: `The composition "${id}" has the same name as the ${shadowed.source} module "${id}" (${shadowed.file ?? "built in"}); clips placing "${id}" get the composition. Rename one.`,
      });
    project.modules.set(id, compositionModule(id, file));
  }
};

/** The project's compositions, resolved, for evaluating timelines that place them. */
export const compositionsOf = (
  project: LoadedProject,
): Record<string, Composition> =>
  Object.fromEntries(
    [...project.compositions.values()].flatMap((c) =>
      c.timeline ? [[c.id, compositionOf(c.timeline, c.path)]] : [],
    ),
  );

/** The id of a composition from its file name, checked: the name a new composition must have. */
export const compositionId = (name: string): string => {
  const id = basename(name).replace(COMPOSITION_FILE, "");
  if (!COMPOSITION_ID.test(id) || id === MAIN)
    throw new Error(
      `"${name}" cannot be a composition's name: use letters, digits, - and _, and not "main".`,
    );
  return id;
};

/** Creates an empty composition in the project's `timelines/` folder; returns its id. */
export const createComposition = async (
  project: LoadedProject,
  name: string,
): Promise<string> => {
  const id = compositionId(name);
  if (
    project.compositions.has(id) ||
    project.modules.get(id)?.source === "composition"
  )
    throw new Error(`The composition "${id}" already exists.`);
  const dir = join(project.dir, "timelines");
  const path = join(dir, `${id}.rio.json`);
  if (await exists(path))
    throw new Error(
      `${relative(project.workspace.root, path)} already exists.`,
    );
  const timeline: Timeline = {
    $schema: relative(
      dir,
      join(project.workspace.root, ".rio", "schemas", "timeline.schema.json"),
    )
      .split("\\")
      .join("/"),
    format: CURRENT_FORMAT.timeline,
    markers: [],
    tracks: [{ id: "track-1", clips: [] }],
  };
  await writeFile(path, `${JSON.stringify(timeline, null, 2)}\n`, {
    flag: "wx",
  });
  return id;
};

/** Writes the project's timeline (or, given an id, one of its compositions) back to its file. Refuses one made by a newer Rio. */
export const saveTimeline = async (
  project: LoadedProject,
  timeline: Timeline,
  id: string = MAIN,
): Promise<void> => {
  if (id !== MAIN) {
    const composition = project.compositions.get(id);
    if (!composition)
      throw new Error(`Project "${project.name}" has no composition "${id}".`);
    if (composition.newer)
      throw new Error(
        `${composition.path} was made by a newer Rio; update Rio to edit it.`,
      );
    await writeFile(
      join(project.workspace.root, composition.path),
      `${JSON.stringify(timeline, null, 2)}\n`,
    );
    composition.timeline = timeline;
    return;
  }
  if (project.timelineNewer)
    throw new Error(
      `${project.timelinePath} was made by a newer Rio; update Rio to edit it.`,
    );
  if (!project.timelinePath)
    throw new Error(`Project "${project.name}" has no timeline file.`);
  await writeFile(
    join(project.workspace.root, project.timelinePath),
    `${JSON.stringify(timeline, null, 2)}\n`,
  );
  project.timeline = timeline;
};
