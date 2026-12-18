import type {
  ClipSpan,
  Diagnostic,
  ProjectFile,
  Timeline,
  TimelineOp,
} from "@riocomposer/timeline";

/** What the Rio built-in's two halves say to each other. Types only: the UI never loads the engine. */

export type ProjectSummary = { name: string; errors: number; warnings: number };

/** The export running now, or the last one. */
export type ExportStatus = {
  project: string;
  path: string;
  state: "running" | "done" | "failed";
  /** Share of frames drawn, 0 to 1. */
  done: number;
  message?: string;
};

export type ExportResult = {
  path: string;
  frames: number;
  seconds: number;
  codec?: string;
  warnings: string[];
};

export type SnapshotResult = {
  /** One per time asked for. */
  frames: { time: number; png?: Uint8Array; path?: string }[];
  warnings: string[];
};

export type RioState = {
  root?: string;
  name?: string;
  /** Whether the workspace's own module code may run. */
  trusted: boolean;
  projects: ProjectSummary[];
  selected?: string;
  recent: string[];
  diagnostics: Diagnostic[];
  export?: ExportStatus;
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

/** A workspace or project module for the renderer: bundled code, or an HTML page (ADR 0028). */
export type ModuleCode = {
  id: string;
  code?: string;
  html?: { path: string; source: string; scripts: boolean };
};

/** Everything the render page needs to draw a project, with no access to disk but its pictures. */
export type RenderProject = {
  name: string;
  dir: string;
  root: string;
  file: ProjectFile;
  timeline: Timeline;
  scriptMarkers: ScriptMarkerView[];
  modules: ModuleCode[];
};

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
  /** Renders the project to an MP4, by default `<project>/renders/<name>.mp4`. */
  exportVideo(
    name?: string,
    options?: { path?: string; from?: number; to?: number },
  ): ExportResult;
  cancelExport(): RioState;
  /** Draws the project at the given times; with `path`, writes them as PNG files. */
  snapshot(
    name: string | undefined,
    times: number[],
    options?: { path?: string; maxWidth?: number },
  ): SnapshotResult;
  undo(name?: string): ProjectView;
  redo(name?: string): ProjectView;
};

export const RIO_CHANGED = "changed";
