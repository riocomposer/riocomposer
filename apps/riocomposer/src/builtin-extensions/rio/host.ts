import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import {
  checkProject,
  checkWorkspace,
  createComposition,
  createProject,
  createWorkspace,
  findWorkspaceRoot,
  formatTimeline,
  type LoadedProject,
  type LoadedWorkspace,
  loadProject,
  loadWorkspace,
  MAIN,
  saveTimeline,
  writeSchemas,
} from "@riocomposer/engine";
import {
  type Disposable,
  defineHostExtension,
  type HostContext,
} from "@riocomposer/sdk/host";
import {
  compositionOf,
  type Diagnostic,
  History,
  type Timeline,
  type TimelineOp,
  timelineDuration,
} from "@riocomposer/timeline";
import { columnWidth } from "../../common/settings";
import { rioHostCommands } from "./hostCommands";
import { ApplicationMemory, WorkspaceMemory } from "./persistence";
import {
  type CompositionView,
  type ExportStatus,
  type ModuleView,
  type ProjectView,
  RIO_CHANGED,
  type RioHostMethods,
  type RioState,
} from "./protocol";
import {
  defaultVideoPath,
  moduleCodesOf,
  renderProjectOf,
  scriptMarkersOf,
} from "./renderJob";
import { WorkspaceFiles } from "./WorkspaceFiles";

/** One timeline file of a project: the main one or a composition (ADR 0033). Each has its own undo. */
type FileState = {
  history: History;
  /** The last timeline that parsed: kept while the file on disk is broken. */
  timeline?: Timeline;
  broken: boolean;
  /** What Rio itself last wrote, so its own writes are not mistaken for outside edits. */
  written?: string;
};

type ProjectState = {
  project: LoadedProject;
  diagnostics: Diagnostic[];
  /** By composition id; the main timeline is `MAIN`. */
  files: Map<string, FileState>;
  /** The composition the editor shows and edits by default. */
  open: string;
};

const pathOf = (project: LoadedProject, id: string) =>
  id === MAIN ? project.timelinePath : project.compositions.get(id)?.path;

const timelineOf = (project: LoadedProject, id: string) =>
  id === MAIN ? project.timeline : project.compositions.get(id)?.timeline;

const setTimelineOf = (
  project: LoadedProject,
  id: string,
  timeline: Timeline,
) => {
  if (id === MAIN) project.timeline = timeline;
  else {
    const composition = project.compositions.get(id);
    if (composition) composition.timeline = timeline;
  }
};

const expandHome = (path: string) =>
  path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;

const count = (diagnostics: Diagnostic[], severity: Diagnostic["severity"]) =>
  diagnostics.filter((d) => d.severity === severity).length;

/** The host half of Rio: the open workspace, its projects, their undo history, and the files on disk. */
export class RioHost {
  private workspaceFiles?: WorkspaceFiles;
  get files() {
    const ws = this.workspace();
    this.workspaceFiles ??= new WorkspaceFiles(ws.root);
    return this.workspaceFiles;
  }
  applyFiles(id: string) {
    return this.serial(async () => {
      const diff = await this.files.apply(id);
      try {
        const result = await this.refresh();
        if (!result) throw Error("Workspace closed.");
        const issues = [
          ...result.diagnostics,
          ...result.projects.flatMap((p) => p.diagnostics),
        ];
        return [
          "Applied file batch.",
          ...issues
            .slice(0, 15)
            .map((d) => `${d.severity} ${d.file ?? ""} ${d.message}`),
          diff,
        ].join("\n");
      } catch (error) {
        return `Files applied. Reload failed: ${error}\n${diff}`;
      }
    });
  }

  private ws?: LoadedWorkspace;
  private selected?: string;
  private readonly projects = new Map<string, ProjectState>();
  private summaries = new Map<string, { errors: number; warnings: number }>();
  private watcher?: Disposable;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private queue: Promise<unknown> = Promise.resolve();
  private exportStatus?: ExportStatus;
  private exportAbort?: AbortController;

  private application: ApplicationMemory;
  private memory?: WorkspaceMemory;
  constructor(private readonly ctx: HostContext) {
    this.application = new ApplicationMemory(ctx.paths.riocomposerHome);
  }

  /** Runs one change at a time, so a file event never interleaves with an operation. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async start(): Promise<void> {
    await this.application.load({
      lastWorkspace: await this.ctx.storage.get("last"),
      recentWorkspaces: await this.ctx.storage.get("recent"),
    });
    const arg = this.ctx.launch.args.find((a) => a.startsWith("--workspace="));
    const path = arg?.slice("--workspace=".length) ?? this.application.last;
    if (!path) return;
    try {
      await this.openRoot(path, Boolean(arg));
    } catch (error) {
      this.ctx.log.warn("Could not open the last workspace", error);
    }
  }

  dispose(): void {
    this.memory?.dispose();
    this.watcher?.dispose();
    clearTimeout(this.refreshTimer);
  }

  private async trusted(root: string): Promise<boolean> {
    return ((await this.ctx.storage.get<string[]>("trusted")) ?? []).includes(
      root,
    );
  }

  private async openRoot(path: string, fromLaunch = false): Promise<void> {
    const start = resolve(expandHome(path));
    const root = await findWorkspaceRoot(start);
    if (!root) {
      throw new Error(
        `${path} is not a Rio workspace (there is no rio.workspace.json in it or above it). Create one with rio.newWorkspace.`,
      );
    }
    this.memory?.dispose();
    this.watcher?.dispose();
    this.projects.clear();
    this.ws = await loadWorkspace(root, {
      runModules: await this.trusted(root),
    });
    this.workspaceFiles = undefined;
    // The JSON schemas editors check the files against follow this Rio's formats.
    await writeSchemas(root).catch(() => undefined);
    this.memory = await WorkspaceMemory.open(
      root,
      this.ctx.paths.riocomposerHome,
      () => this.changed(),
    );
    const remembered = this.memory.selected;
    const inside = start.slice(root.length + 1).split(sep);
    this.selected =
      inside[0] === "projects" &&
      inside[1] &&
      this.ws.projects.includes(inside[1])
        ? inside[1]
        : remembered && this.ws.projects.includes(remembered)
          ? remembered
          : this.ws.projects[0];
    await this.memory.save({ selectedProject: this.selected });
    await this.summarize();
    this.watcher = this.ctx.fs.watch(
      root,
      (change) => {
        if (
          change.path.includes(`${sep}.rio${sep}`) ||
          change.path.includes(`${sep}.riocomposer${sep}`) ||
          change.path.includes(`${sep}.git${sep}`)
        )
          return;
        clearTimeout(this.refreshTimer);
        this.refreshTimer = setTimeout(
          () => void this.serial(() => this.refresh()),
          200,
        );
      },
      { recursive: true },
    );
    await this.application.remember(root);
    if (!fromLaunch) this.changed();
  }

  private changed(): void {
    this.ctx.rpc.emit(RIO_CHANGED);
  }

  private async summarize() {
    if (!this.ws) return;
    const result = await checkWorkspace(this.ws);
    this.summaries = new Map(
      result.projects.map((p) => [
        p.name,
        {
          errors: count(p.diagnostics, "error"),
          warnings: count(p.diagnostics, "warning"),
        },
      ]),
    );
    return result;
  }

  private workspace(): LoadedWorkspace {
    if (!this.ws)
      throw new Error(
        "No workspace is open. Open one with rio.openWorkspace, or create one with rio.newWorkspace.",
      );
    return this.ws;
  }

  private async load(
    name: string,
    previous?: ProjectState,
  ): Promise<ProjectState> {
    const ws = this.workspace();
    const markers = previous?.project.scriptMarkers;
    const project = await loadProject(ws, name, markers);
    const diagnostics = checkProject(project);
    const state: ProjectState = previous ?? {
      project,
      diagnostics,
      files: new Map(),
      open: MAIN,
    };
    state.project = project;
    state.diagnostics = diagnostics;
    const ids = [MAIN, ...project.compositions.keys()];
    for (const id of [...state.files.keys()])
      if (!ids.includes(id)) state.files.delete(id);
    if (!ids.includes(state.open)) state.open = MAIN;
    for (const id of ids) {
      const file = state.files.get(id) ?? {
        history: new History(),
        broken: false,
      };
      state.files.set(id, file);
      const timeline = timelineOf(project, id);
      if (timeline) {
        file.timeline = timeline;
        file.broken = false;
        continue;
      }
      file.broken = file.timeline !== undefined;
      if (file.broken && file.timeline) {
        setTimelineOf(project, id, file.timeline);
        state.diagnostics.push({
          severity: "warning",
          file: pathOf(project, id),
          message:
            "The file on disk is broken; Rio shows its last good version and will not edit it until it is fixed.",
        });
      }
    }
    return state;
  }

  private async projectState(name?: string): Promise<ProjectState> {
    const ws = this.workspace();
    const target = name ?? this.selected;
    if (!target)
      throw new Error(
        "There are no projects yet. Create one with rio.newProject.",
      );
    if (!ws.projects.includes(target))
      throw new Error(
        `There is no project "${target}". Projects: ${ws.projects.join(", ") || "none"}.`,
      );
    const existing = this.projects.get(target);
    if (existing) return existing;
    const state = await this.load(target);
    for (const [id, file] of state.files)
      file.written = await this.readTimeline(state, id);
    this.projects.set(target, state);
    return state;
  }

  private async readTimeline(
    state: ProjectState,
    id: string,
  ): Promise<string | undefined> {
    const path = pathOf(state.project, id);
    if (!path) return undefined;
    return readFile(join(this.workspace().root, path), "utf8").catch(
      () => undefined,
    );
  }

  /** A composition of the project, or the one open in the editor. */
  private file(
    state: ProjectState,
    composition = state.open,
  ): { id: string; file: FileState } {
    const file = state.files.get(composition);
    if (!file)
      throw new Error(
        `Project "${state.project.name}" has no composition "${composition}". Compositions: ${[...state.files.keys()].join(", ")}.`,
      );
    return { id: composition, file };
  }

  /** Files changed on disk (an editor, the agent, git): reload, and make outside edits undoable. */
  private async refresh() {
    const ws = this.ws;
    if (!ws) return;
    this.ws = await loadWorkspace(ws.root, ws.options);
    for (const [name, state] of this.projects) {
      if (!this.ws.projects.includes(name)) {
        this.projects.delete(name);
        continue;
      }
      const before = new Map(
        [...state.files].map(([id, file]) => [id, file.timeline]),
      );
      await this.load(name, state);
      for (const [id, file] of state.files) {
        const text = await this.readTimeline(state, id);
        const was = before.get(id);
        if (
          text !== file.written &&
          was &&
          file.timeline &&
          !file.broken &&
          JSON.stringify(was) !== JSON.stringify(file.timeline)
        ) {
          file.history.recordReplace(was, file.timeline, "Edit outside Rio");
        }
        if (!file.broken) file.written = text;
      }
    }
    if (!this.selected || !this.ws.projects.includes(this.selected)) {
      this.selected = this.ws.projects[0];
      await this.memory?.save({ selectedProject: this.selected });
    }
    const result = await this.summarize();
    this.changed();
    return result;
  }

  private async write(
    state: ProjectState,
    id: string,
    timeline: Timeline,
  ): Promise<void> {
    const { file } = this.file(state, id);
    const path = pathOf(state.project, id);
    if (file.broken) {
      throw new Error(
        `${path} is broken on disk (${state.project.diagnostics.find((d) => d.severity === "error" && d.file === path)?.message ?? "invalid"}). Fix the file first; Rio will not overwrite it.`,
      );
    }
    await saveTimeline(state.project, timeline, id);
    file.written = `${JSON.stringify(timeline, null, 2)}\n`;
    await this.load(state.project.name, state);
    await this.summarize();
    this.changed();
  }

  private view(state: ProjectState, composition?: string): ProjectView {
    const { project } = state;
    const { id: open, file } = this.file(state, composition);
    const main = open === MAIN;
    const resolved = main
      ? project.resolved
      : file.timeline
        ? compositionOf(file.timeline, pathOf(project, open)).resolved
        : undefined;
    return {
      name: project.name,
      dir: project.dir,
      root: this.workspace().root,
      file: project.file,
      composition: open,
      compositions: this.compositionViews(state),
      timeline: file.timeline,
      broken: file.broken,
      clips: Object.fromEntries(
        [...(resolved?.clips ?? new Map()).entries()].map(([id, span]) => [
          id,
          span ?? null,
        ]),
      ),
      markers: resolved?.markers ?? {},
      scriptMarkers: main ? scriptMarkersOf(project) : [],
      duration: resolved ? timelineDuration(resolved) : 0,
      diagnostics: state.diagnostics,
      canUndo: file.history.canUndo,
      canRedo: file.history.canRedo,
    };
  }

  /** The main timeline, then every composition: what the Compositions widget lists and nested clips draw. */
  private compositionViews(state: ProjectState): CompositionView[] {
    const { project } = state;
    return [...state.files].map(([id, file]) => {
      const path = pathOf(project, id) ?? "";
      if (id === MAIN)
        return {
          id,
          path,
          main: true,
          duration: project.resolved ? timelineDuration(project.resolved) : 0,
          beats: [],
          broken: file.broken,
        };
      const composition = file.timeline
        ? compositionOf(file.timeline, path)
        : undefined;
      return {
        id,
        path,
        main: false,
        timeline: file.timeline,
        duration: composition?.duration ?? 0,
        beats: composition?.beats.map((b) => b.id) ?? [],
        broken: file.broken,
      };
    });
  }

  private stateView(): RioState {
    const ws = this.ws;
    return {
      root: ws?.root,
      name: ws?.file?.name,
      trusted: ws ? !ws.modulesSkipped : false,
      projects: (ws?.projects ?? []).map((name) => ({
        name,
        ...(this.summaries.get(name) ?? { errors: 0, warnings: 0 }),
      })),
      selected: this.selected,
      namesWidth: this.memory?.namesWidth,
      defaultNamesWidth: this.memory?.inspect("timelineNamesWidth").effective,
      recent: [],
      diagnostics: ws?.diagnostics ?? [],
      export: this.exportStatus,
    };
  }

  /** A project as the render page draws it: the editor's timeline, even while the file is broken. */
  private renderable(name?: string) {
    return this.serial(async () => {
      const state = await this.projectState(name);
      return renderProjectOf(
        state.project,
        state.files.get(MAIN)?.timeline,
        Object.fromEntries(
          [...state.files].flatMap(([id, f]) =>
            id !== MAIN && f.timeline ? [[id, f.timeline]] : [],
          ),
        ),
      );
    });
  }

  /** A path the user or the agent gave, relative to the workspace. */
  private outputPath(path: string, extension: string): string {
    const absolute = resolve(this.workspace().root, expandHome(path));
    return extname(absolute) ? absolute : `${absolute}${extension}`;
  }

  private setExport(status: ExportStatus | undefined): void {
    this.exportStatus = status;
    this.changed();
  }

  readonly methods: {
    [K in keyof RioHostMethods]: (
      ...args: Parameters<RioHostMethods[K]>
    ) => Promise<ReturnType<RioHostMethods[K]>>;
  } = {
    state: async () => ({
      ...this.stateView(),
      recent: this.application.recent,
    }),
    saveNamesWidth: (root, width) =>
      this.serial(async () => {
        if (root !== this.ws?.root) return;
        await this.memory?.save({
          timeline:
            width === undefined
              ? undefined
              : { namesWidth: columnWidth.parse(width) },
        });
        this.changed();
      }),
    open: (path) =>
      this.serial(async () => {
        await this.openRoot(path);
        return this.stateView();
      }),
    create: (path, name) =>
      this.serial(async () => {
        const root = resolve(expandHome(path));
        await createWorkspace(
          root,
          name ?? root.split(sep).pop() ?? "Workspace",
        );
        await this.openRoot(root);
        return this.stateView();
      }),
    newProject: (name, options) =>
      this.serial(async () => {
        const ws = this.workspace();
        await createProject(ws.root, name, options);
        this.ws = await loadWorkspace(ws.root, ws.options);
        this.selected = name;
        await this.memory?.save({ selectedProject: name });
        await this.summarize();
        this.changed();
        return this.stateView();
      }),
    select: (name) =>
      this.serial(async () => {
        await this.projectState(name);
        this.selected = name;
        await this.memory?.save({ selectedProject: name });
        this.changed();
        return this.stateView();
      }),
    trust: () =>
      this.serial(async () => {
        const root = this.workspace().root;
        const trusted = (await this.ctx.storage.get<string[]>("trusted")) ?? [];
        if (!trusted.includes(root))
          await this.ctx.storage.set("trusted", [...trusted, root]);
        await this.openRoot(root);
        return this.stateView();
      }),
    check: () => this.serial(async () => checkWorkspace(this.workspace())),
    project: (name, composition) =>
      this.serial(async () =>
        this.view(await this.projectState(name), composition),
      ),
    timelineText: (name, at) =>
      this.serial(async () =>
        formatTimeline((await this.projectState(name)).project, at),
      ),
    modules: (name) =>
      this.serial(async () => {
        const modules =
          name || this.selected
            ? (await this.projectState(name)).project.modules
            : this.workspace().modules;
        return [...modules.values()].map<ModuleView>((m) => ({
          id: m.id,
          kind: m.kind,
          title: m.title,
          description: m.description,
          source: m.source,
          params: m.paramsJsonSchema,
        }));
      }),
    moduleCode: (name) =>
      this.serial(async () =>
        moduleCodesOf((await this.projectState(name)).project),
      ),
    apply: (name, op: TimelineOp, label, composition) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        const { id, file } = this.file(state, composition);
        if (!file.timeline)
          throw new Error(
            `${pathOf(state.project, id) ?? `Project "${state.project.name}"`} has no readable timeline.`,
          );
        const next = file.history.apply(file.timeline, op, label);
        try {
          await this.write(state, id, next);
        } catch (error) {
          file.history.discardLast();
          throw error;
        }
        return this.view(state, id);
      }),
    openComposition: (name, composition) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        state.open = this.file(state, composition).id;
        this.changed();
        return this.view(state);
      }),
    newComposition: (name, composition) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        const id = await createComposition(state.project, composition);
        await this.load(state.project.name, state);
        const file = state.files.get(id);
        if (file) file.written = await this.readTimeline(state, id);
        state.open = id;
        await this.summarize();
        this.changed();
        return this.view(state);
      }),
    exportVideo: async (name, options = {}) => {
      if (this.exportStatus?.state === "running")
        throw new Error(
          `"${this.exportStatus.project}" is still exporting. Wait for it, or cancel it with rio.cancelExport.`,
        );
      const project = await this.renderable(name);
      const loaded = (await this.projectState(name)).project;
      const path = options.path
        ? this.outputPath(options.path, ".mp4")
        : defaultVideoPath(loaded);
      const abort = new AbortController();
      this.exportAbort = abort;
      const status: ExportStatus = {
        project: project.name,
        path,
        state: "running",
        done: 0,
      };
      this.setExport(status);
      let lastShown = 0;
      try {
        const result = await this.ctx.render(
          {
            project,
            output: { kind: "video", path, from: options.from, to: options.to },
          },
          {
            signal: abort.signal,
            onProgress: (done) => {
              status.done = done;
              if (done - lastShown >= 0.02) {
                lastShown = done;
                this.setExport({ ...status });
              }
            },
          },
        );
        this.setExport({ ...status, state: "done", done: 1 });
        return {
          path,
          frames: result.frames,
          seconds: result.ms / 1000,
          codec: result.codec,
          warnings: result.warnings,
        };
      } catch (error) {
        this.setExport({
          ...status,
          state: "failed",
          message: (error as Error).message,
        });
        throw error;
      } finally {
        if (this.exportAbort === abort) this.exportAbort = undefined;
      }
    },
    cancelExport: async () => {
      if (!this.exportAbort) throw new Error("Nothing is exporting.");
      this.exportAbort.abort();
      return this.stateView();
    },
    snapshot: async (name, times, options = {}) => {
      if (!times.length) throw new Error("Give at least one time.");
      const project = await this.renderable(name);
      const result = await this.ctx.render({
        project,
        output: { kind: "frames", times, maxWidth: options.maxWidth },
      });
      const frames = await Promise.all(
        (result.pictures ?? []).map(async ({ time, png }, i) => {
          if (!options.path) return { time, png };
          const base = this.outputPath(options.path, ".png");
          const path =
            times.length === 1
              ? base
              : base.replace(/(\.[^.]+)$/, `-${i + 1}$1`);
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, png);
          return { time, path };
        }),
      );
      return { frames, warnings: result.warnings };
    },
    undo: (name, composition) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        const { id, file } = this.file(state, composition);
        if (!file.timeline) throw new Error("Nothing to undo.");
        const result = file.history.undo(file.timeline);
        if (!result) throw new Error("Nothing to undo.");
        await this.write(state, id, result.timeline);
        return this.view(state, id);
      }),
    redo: (name, composition) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        const { id, file } = this.file(state, composition);
        if (!file.timeline) throw new Error("Nothing to redo.");
        const result = file.history.redo(file.timeline);
        if (!result) throw new Error("Nothing to redo.");
        await this.write(state, id, result.timeline);
        return this.view(state, id);
      }),
  };
}

export default defineHostExtension({
  async activate(ctx) {
    const host = new RioHost(ctx);
    const disposables: Disposable[] = [{ dispose: () => host.dispose() }];
    for (const [method, handler] of Object.entries(host.methods)) {
      disposables.push(
        ctx.rpc.handle(method, handler as (...args: unknown[]) => unknown),
      );
    }
    for (const command of rioHostCommands(ctx, host))
      disposables.push(ctx.commands.register(command));
    await host.start();
    return disposables;
  },
});
