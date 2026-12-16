import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";
import {
  checkProject,
  checkWorkspace,
  createProject,
  createWorkspace,
  findWorkspaceRoot,
  formatTimeline,
  type LoadedProject,
  type LoadedWorkspace,
  loadProject,
  loadWorkspace,
  saveTimeline,
} from "@riocomposer/engine";
import {
  type Disposable,
  defineHostExtension,
  type HostContext,
} from "@riocomposer/sdk/host";
import {
  type Diagnostic,
  History,
  type Timeline,
  type TimelineOp,
  timelineDuration,
} from "@riocomposer/timeline";
import {
  type ModuleView,
  type ProjectView,
  RIO_CHANGED,
  type RioHostMethods,
  type RioState,
} from "./protocol";

type ProjectState = {
  project: LoadedProject;
  diagnostics: Diagnostic[];
  history: History;
  /** The last timeline that parsed: kept while the file on disk is broken. */
  timeline?: Timeline;
  broken: boolean;
  /** What Rio itself last wrote, so its own writes are not mistaken for outside edits. */
  written?: string;
};

const expandHome = (path: string) =>
  path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;

const count = (diagnostics: Diagnostic[], severity: Diagnostic["severity"]) =>
  diagnostics.filter((d) => d.severity === severity).length;

/** The host half of Rio: the open workspace, its projects, their undo history, and the files on disk. */
export class RioHost {
  private ws?: LoadedWorkspace;
  private selected?: string;
  private readonly projects = new Map<string, ProjectState>();
  private summaries = new Map<string, { errors: number; warnings: number }>();
  private watcher?: Disposable;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly ctx: HostContext) {}

  /** Runs one change at a time, so a file event never interleaves with an operation. */
  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  async start(): Promise<void> {
    const arg = this.ctx.launch.args.find((a) => a.startsWith("--workspace="));
    const path =
      arg?.slice("--workspace=".length) ??
      (await this.ctx.storage.get<string>("last"));
    if (!path) return;
    try {
      await this.openRoot(path, Boolean(arg));
    } catch (error) {
      this.ctx.log.warn("Could not open the last workspace", error);
    }
  }

  dispose(): void {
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
    this.watcher?.dispose();
    this.projects.clear();
    this.ws = await loadWorkspace(root, {
      runModules: await this.trusted(root),
    });
    const inside = start.slice(root.length + 1).split(sep);
    this.selected =
      inside[0] === "projects" &&
      inside[1] &&
      this.ws.projects.includes(inside[1])
        ? inside[1]
        : this.ws.projects[0];
    await this.summarize();
    this.watcher = this.ctx.fs.watch(
      root,
      (change) => {
        if (
          change.path.includes(`${sep}.rio${sep}`) ||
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
    await this.ctx.storage.set("last", root);
    const recent = (
      (await this.ctx.storage.get<string[]>("recent")) ?? []
    ).filter((r) => r !== root);
    await this.ctx.storage.set("recent", [root, ...recent].slice(0, 10));
    if (!fromLaunch) this.changed();
  }

  private changed(): void {
    this.ctx.rpc.emit(RIO_CHANGED);
  }

  private async summarize(): Promise<void> {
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
      history: new History(),
      broken: false,
    };
    state.project = project;
    state.diagnostics = diagnostics;
    if (project.timeline) {
      state.timeline = project.timeline;
      state.broken = false;
    } else {
      state.broken = state.timeline !== undefined;
      if (state.broken && state.timeline) {
        project.timeline = state.timeline;
        state.diagnostics = [
          ...diagnostics,
          {
            severity: "warning",
            file: project.timelinePath,
            message:
              "The file on disk is broken; Rio shows its last good version and will not edit it until it is fixed.",
          },
        ];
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
    state.written = await this.readTimeline(state);
    this.projects.set(target, state);
    return state;
  }

  private async readTimeline(state: ProjectState): Promise<string | undefined> {
    if (!state.project.timelinePath) return undefined;
    return readFile(
      join(this.workspace().root, state.project.timelinePath),
      "utf8",
    ).catch(() => undefined);
  }

  /** Files changed on disk (an editor, the agent, git): reload, and make outside edits undoable. */
  private async refresh(): Promise<void> {
    const ws = this.ws;
    if (!ws) return;
    this.ws = await loadWorkspace(ws.root, ws.options);
    for (const [name, state] of this.projects) {
      if (!this.ws.projects.includes(name)) {
        this.projects.delete(name);
        continue;
      }
      const before = state.timeline;
      const text = await this.readTimeline(state);
      await this.load(name, state);
      if (
        text !== state.written &&
        before &&
        state.timeline &&
        !state.broken &&
        JSON.stringify(before) !== JSON.stringify(state.timeline)
      ) {
        state.history.recordReplace(before, state.timeline, "Edit outside Rio");
      }
      if (!state.broken) state.written = text;
    }
    if (this.selected && !this.ws.projects.includes(this.selected))
      this.selected = this.ws.projects[0];
    await this.summarize();
    this.changed();
  }

  private async write(state: ProjectState, timeline: Timeline): Promise<void> {
    if (state.broken) {
      throw new Error(
        `${state.project.timelinePath} is broken on disk (${state.project.diagnostics.find((d) => d.severity === "error")?.message ?? "invalid"}). Fix the file first; Rio will not overwrite it.`,
      );
    }
    await saveTimeline(state.project, timeline);
    state.written = `${JSON.stringify(timeline, null, 2)}\n`;
    await this.load(state.project.name, state);
    await this.summarize();
    this.changed();
  }

  private view(state: ProjectState): ProjectView {
    const { project } = state;
    const resolved = project.resolved;
    return {
      name: project.name,
      dir: project.dir,
      root: this.workspace().root,
      file: project.file,
      timeline: state.timeline,
      broken: state.broken,
      clips: Object.fromEntries(
        [...(resolved?.clips ?? new Map()).entries()].map(([id, span]) => [
          id,
          span ?? null,
        ]),
      ),
      markers: resolved?.markers ?? {},
      scriptMarkers: (project.script?.markers ?? []).map((m) => ({
        id: m.id,
        word: project.script?.words[m.wordIndex]?.text ?? "",
        time: project.scriptMarkers[m.id],
        ...(m.cue ? { cue: m.cue } : {}),
      })),
      duration: resolved ? timelineDuration(resolved) : 0,
      diagnostics: state.diagnostics,
      canUndo: state.history.canUndo,
      canRedo: state.history.canRedo,
    };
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
      recent: [],
      diagnostics: ws?.diagnostics ?? [],
    };
  }

  readonly methods: {
    [K in keyof RioHostMethods]: (
      ...args: Parameters<RioHostMethods[K]>
    ) => Promise<ReturnType<RioHostMethods[K]>>;
  } = {
    state: async () => ({
      ...this.stateView(),
      recent: (await this.ctx.storage.get<string[]>("recent")) ?? [],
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
        await this.summarize();
        this.changed();
        return this.stateView();
      }),
    select: (name) =>
      this.serial(async () => {
        await this.projectState(name);
        this.selected = name;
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
    project: (name) =>
      this.serial(async () => this.view(await this.projectState(name))),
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
        [...(await this.projectState(name)).project.modules.values()]
          .filter((m) => m.code !== undefined)
          .map((m) => ({ id: m.id, code: m.code as string })),
      ),
    apply: (name, op: TimelineOp, label) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        if (!state.timeline)
          throw new Error(
            `Project "${state.project.name}" has no readable timeline.`,
          );
        const next = state.history.apply(state.timeline, op, label);
        try {
          await this.write(state, next);
        } catch (error) {
          state.history.discardLast();
          throw error;
        }
        return this.view(state);
      }),
    undo: (name) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        if (!state.timeline) throw new Error("Nothing to undo.");
        const result = state.history.undo(state.timeline);
        if (!result) throw new Error("Nothing to undo.");
        await this.write(state, result.timeline);
        return this.view(state);
      }),
    redo: (name) =>
      this.serial(async () => {
        const state = await this.projectState(name);
        if (!state.timeline) throw new Error("Nothing to redo.");
        const result = state.history.redo(state.timeline);
        if (!result) throw new Error("Nothing to redo.");
        await this.write(state, result.timeline);
        return this.view(state);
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
    await host.start();
    return disposables;
  },
});
