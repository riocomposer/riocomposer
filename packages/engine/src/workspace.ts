import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import {
  type Cue,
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
import { builtinModules, loadModuleDir, type ModuleInfo } from "./modules";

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
  if (options.runModules) {
    const loaded = await loadModuleDir(
      join(root, "modules"),
      "workspace",
      root,
    );
    for (const [id, info] of loaded.modules) modules.set(id, info);
    diagnostics.push(...loaded.diagnostics);
  }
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

  if (workspace.options.runModules) {
    const own = await loadModuleDir(join(dir, "modules"), "project", root);
    for (const [id, info] of own.modules) project.modules.set(id, info);
    diagnostics.push(...own.diagnostics);
  }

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

/** Writes the project's timeline back to its file. Refuses one made by a newer Rio. */
export const saveTimeline = async (
  project: LoadedProject,
  timeline: Timeline,
): Promise<void> => {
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
