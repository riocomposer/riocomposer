import { createHash, randomUUID } from "node:crypto";
import {
  access,
  constants,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import {
  columnWidth,
  defaults,
  readSettings,
  type Scope,
  type Settings,
  type WorkspaceSettings,
} from "../../common/settings";
import { JsonFile } from "../../main/services/store/JsonFile";

const application = z.object({
  lastWorkspace: z.string().optional(),
  recentWorkspaces: z.array(z.string()).default([]),
});
const workspace = z
  .object({
    selectedProject: z.string().optional().catch(undefined),
    timeline: z.object({ namesWidth: columnWidth }).optional().catch(undefined),
  })
  .passthrough();
type WorkspaceState = z.infer<typeof workspace>;

export class ApplicationMemory {
  private file: JsonFile<unknown>;
  private data = application.parse({});
  constructor(home: string) {
    this.file = new JsonFile(join(home, "state.json"));
  }
  async load(legacy: { lastWorkspace: unknown; recentWorkspaces: unknown }) {
    const stored = await this.file.read();
    const result = application.safeParse(stored ?? legacy);
    if (result.success) {
      this.data = result.data;
      if (stored === undefined && (this.last || this.recent.length))
        await this.file.write(this.data);
    }
  }
  get last() {
    return this.data.lastWorkspace;
  }
  get recent() {
    return this.data.recentWorkspaces;
  }
  async remember(root: string) {
    this.data = {
      lastWorkspace: root,
      recentWorkspaces: [root, ...this.recent.filter((r) => r !== root)].slice(
        0,
        10,
      ),
    };
    await this.file.write(this.data);
  }
}

async function regular(path: string, dir = false) {
  const stat = await lstat(path).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== "ENOENT") throw err;
    return undefined;
  });
  if (stat && !(dir ? stat.isDirectory() : stat.isFile()))
    throw Error(`Unsafe workspace path: ${path}`);
}
async function prepare(dir: string) {
  await regular(dir, true);
  await mkdir(dir, { recursive: true });
  await access(dir, constants.W_OK);
  for (const name of [
    ".gitignore",
    "state.local.json",
    "settings.local.json",
    "settings.json",
  ])
    await regular(join(dir, name));
  const path = join(dir, ".gitignore");
  const rules = await readFile(path, "utf8").catch(
    (err: NodeJS.ErrnoException) => {
      if (err.code !== "ENOENT") throw err;
      return "";
    },
  );
  if (!rules.split(/\r?\n/).includes("*.local.json")) {
    const tmp = join(dir, randomUUID());
    await writeFile(
      tmp,
      `${rules}${rules && !rules.endsWith("\n") ? "\n" : ""}*.local.json\n`,
      { flag: "wx" },
    );
    await rename(tmp, path);
  }
}

export class WorkspaceMemory {
  private state: WorkspaceState = {};
  private file: JsonFile<unknown>;
  private sources: Record<Scope, Partial<Settings>> = {
    user: {},
    workspace: {},
    local: {},
  };
  private watchers: Array<() => void> = [];
  private files: Partial<Record<Scope, JsonFile<unknown>>> = {};
  private constructor(
    dir: string,
    private fallback: string,
    private notify: () => void,
  ) {
    this.file = new JsonFile(join(dir, "state.local.json"));
  }
  static async open(root: string, home: string, notify: () => void) {
    const canonical = await realpath(root);
    const fallback = join(
      home,
      "workspaces",
      createHash("sha256").update(canonical).digest("hex"),
    );
    const dir = join(root, ".riocomposer");
    let target = dir;
    try {
      await prepare(dir);
    } catch {
      target = fallback;
      await mkdir(target, { recursive: true });
    }
    const memory = new WorkspaceMemory(target, fallback, notify);
    memory.state = workspace.catch({}).parse(await memory.file.read());
    await memory.watch("user", join(home, "settings.json"));
    try {
      await regular(dir, true);
      await regular(join(dir, "settings.json"));
      await memory.watch("workspace", join(dir, "settings.json"));
    } catch (error) {
      console.warn("Unable to read workspace settings", error);
    }
    await memory.watch("local", join(target, "settings.local.json"));
    return memory;
  }
  private async watch(scope: Scope, path: string) {
    const file = new JsonFile<unknown>(path);
    this.files[scope] = file;
    this.sources[scope] = readSettings(await file.read(), scope);
    this.watchers.push(
      file.onExternalChange(
        (value) => {
          this.sources[scope] = readSettings(value, scope);
          this.notify();
        },
        {
          createDir: false,
          onDelete: () => {
            this.sources[scope] = {};
            this.notify();
          },
        },
      ),
    );
  }
  dispose() {
    for (const stop of this.watchers) stop();
  }
  inspect<K extends keyof Settings>(key: K) {
    const { user, workspace, local } = this.sources;
    return {
      default: defaults[key],
      user: user[key],
      workspace: workspace[key],
      local: local[key],
      effective: local[key] ?? workspace[key] ?? user[key] ?? defaults[key],
    };
  }
  async update(
    scope: "local" | "workspace",
    patch: Partial<WorkspaceSettings>,
  ) {
    const file = this.files[scope];
    if (!file) throw Error("Settings unavailable");
    const values = {
      ...this.sources[scope],
      ...readSettings(patch, scope, true),
    };
    await file.write(values);
    this.sources[scope] = values;
    this.notify();
  }
  get selected() {
    return this.state.selectedProject;
  }
  get namesWidth() {
    return this.state.timeline?.namesWidth;
  }
  async save(patch: Pick<WorkspaceState, "selectedProject" | "timeline">) {
    const next = workspace.parse({ ...this.state, ...patch });
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    try {
      await this.file.write(next);
    } catch {
      this.file = new JsonFile(join(this.fallback, "state.local.json"));
      await this.file.write(next);
    }
    this.state = next;
  }
}
