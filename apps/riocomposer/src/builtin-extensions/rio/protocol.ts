import type {
  ClipSpan,
  Diagnostic,
  ProjectFile,
  Timeline,
  TimelineOp,
} from "@riocomposer/timeline";

/** What the Rio built-in's two halves say to each other. Types only: the UI never loads the engine. */

export type ProjectSummary = { name: string; errors: number; warnings: number };

export type RioState = {
  root?: string;
  name?: string;
  /** Whether the workspace's own module code may run. */
  trusted: boolean;
  projects: ProjectSummary[];
  selected?: string;
  recent: string[];
  diagnostics: Diagnostic[];
};

export type ScriptMarkerView = {
  id: string;
  word: string;
  time?: number;
  /** What it gives params that follow cues: `Brazil{focus=BR}`. */
  cue?: Record<string, unknown>;
};

export type ProjectView = {
  name: string;
  /** The project's folder and its workspace's, for finding assets. */
  dir: string;
  root: string;
  file?: ProjectFile;
  timeline?: Timeline;
  /** The timeline file on disk is broken; `timeline` is the last good one and edits are refused. */
  broken: boolean;
  clips: Record<string, ClipSpan | null>;
  markers: Record<string, number>;
  scriptMarkers: ScriptMarkerView[];
  duration: number;
  diagnostics: Diagnostic[];
  canUndo: boolean;
  canRedo: boolean;
};

export type ModuleView = {
  id: string;
  kind: string;
  title: string;
  description?: string;
  source: string;
  params: Record<string, unknown>;
};

export type ModuleCode = { id: string; code: string };

export type RioHostMethods = {
  state(): RioState;
  open(path: string): RioState;
  create(path: string, name?: string): RioState;
  newProject(
    name: string,
    options?: { width?: number; height?: number; fps?: number },
  ): RioState;
  select(name: string): RioState;
  trust(): RioState;
  check(): {
    diagnostics: Diagnostic[];
    projects: { name: string; diagnostics: Diagnostic[] }[];
  };
  project(name?: string): ProjectView;
  timelineText(name?: string, at?: number): string;
  modules(name?: string): ModuleView[];
  /** The bundled code of the project's workspace and project modules, for drawing them in the renderer. */
  moduleCode(name?: string): ModuleCode[];
  apply(name: string | undefined, op: TimelineOp, label: string): ProjectView;
  undo(name?: string): ProjectView;
  redo(name?: string): ProjectView;
};

export const RIO_CHANGED = "changed";
