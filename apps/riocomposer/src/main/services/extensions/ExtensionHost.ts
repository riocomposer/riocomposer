import { CODE, type CommandRouter } from "@riocomposer/core";
import type {
  Disposable,
  FileSystem,
  HostContext,
  HostExtension,
  RiocomposerPaths,
} from "@riocomposer/sdk/host";
import type { RenderService } from "../render/RenderService";
import type { SecretStore } from "../store/SecretStore";
import type { StorageService } from "../store/StorageService";

/** A part of Riocomposer that ships with it: a ui half in the renderer and, if it needs Node, a host half here. */
export type BuiltinExtension = {
  id: string;
  displayName: string;
  description?: string;
  host?: HostExtension;
};

export type ExtensionHostDeps = {
  paths: RiocomposerPaths;
  commands: CommandRouter;
  fs: FileSystem;
  secrets: SecretStore;
  storage: StorageService;
  builtins: BuiltinExtension[];
  launchArgs: readonly string[];
  render: RenderService;
  promptSecret: (title: string) => Promise<string | undefined>;
  notify: (message: string, level: "info" | "error") => void;
  onEvent: (extensionId: string, event: string, payload: unknown) => void;
};

type Activated = {
  rpc: Map<string, (...args: unknown[]) => unknown>;
  disposables: Disposable[];
};

/**
 * Activates the host halves of the built-in parts of Riocomposer and routes the
 * UI's calls to them. Nothing is loaded from disk: what exists is fixed.
 */
export class ExtensionHost {
  private readonly activated = new Map<string, Activated>();

  constructor(private readonly deps: ExtensionHostDeps) {}

  async start(): Promise<void> {
    for (const builtin of this.deps.builtins) {
      if (builtin.host) await this.activate(builtin, builtin.host);
    }
  }

  async call(id: string, method: string, args: unknown[]): Promise<unknown> {
    const handler = this.activated.get(id)?.rpc.get(method);
    if (!handler) throw new Error(`"${id}" has no host method "${method}"`);
    return handler(...args);
  }

  dispose(): void {
    for (const { disposables } of this.activated.values()) {
      for (const d of disposables.splice(0).reverse()) {
        try {
          d.dispose();
        } catch (error) {
          console.error("Error disposing a host resource", error);
        }
      }
    }
    this.activated.clear();
  }

  private async activate(builtin: BuiltinExtension, host: HostExtension) {
    const { id } = builtin;
    const entry: Activated = { rpc: new Map(), disposables: [] };
    this.activated.set(id, entry);
    const own = <T extends Disposable>(d: T): T => {
      entry.disposables.push(d);
      return d;
    };
    const log =
      (level: "info" | "warn" | "error") =>
      (...args: unknown[]) =>
        console[level === "info" ? "log" : level](`[${id}]`, ...args);
    const ctx: HostContext = {
      extension: { id, displayName: builtin.displayName, path: "" },
      paths: this.deps.paths,
      notify: (message, level = "info") => this.deps.notify(message, level),
      commands: {
        register: (command) => own(this.deps.commands.register(command, id)),
        execute: (command, args) =>
          this.deps.commands.run(command, args, CODE) as never,
      },
      rpc: {
        handle: (method, handler) => {
          entry.rpc.set(method, handler);
          return own({
            dispose: () => {
              if (entry.rpc.get(method) === handler) entry.rpc.delete(method);
            },
          });
        },
        emit: (event, payload) => this.deps.onEvent(id, event, payload),
      },
      secrets: {
        get: (key) => this.deps.secrets.get(`ext.${id}.${key}`),
        set: (key, value) => this.deps.secrets.set(`ext.${id}.${key}`, value),
        delete: (key) => this.deps.secrets.delete(`ext.${id}.${key}`),
        prompt: async (key, title) => {
          const value = await this.deps.promptSecret(title);
          if (value) await this.deps.secrets.set(`ext.${id}.${key}`, value);
          return value;
        },
      },
      storage: {
        get: async (key) => (await this.deps.storage.get(id, key)) as never,
        set: (key, value) => this.deps.storage.set(id, key, value),
      },
      fs: this.deps.fs,
      log: { info: log("info"), warn: log("warn"), error: log("error") },
      render: (request, options) => this.deps.render.run(request, options),
      launch: { args: this.deps.launchArgs },
    };
    for (const disposable of (await host.activate(ctx)) ?? []) own(disposable);
  }
}
