import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { CommandRouter } from "@riocomposer/core";
import {
  IN_APP_AGENT,
  type Layout,
  type RiocomposerPaths,
} from "@riocomposer/sdk";
import {
  type BrowserWindow,
  dialog,
  nativeImage,
  shell,
  WebContentsView,
} from "electron";
import { builtinHostExtensions } from "../../../builtin-extensions/host";
import { BUILTIN_EXTENSIONS } from "../../../builtin-extensions/manifest";
import type { AgentBackendId } from "../../../common/agentBackends";
import { MAIN_CHAT } from "../../../common/agentChats";
import type { Settings } from "../../../common/host-contract";
import { automation } from "../../automation";
import { paths } from "../../paths";
import { createElectronTransport } from "../../rpc/electronTransport";
import { HostServer } from "../../rpc/HostServer";
import { AgentHost } from "../agent/AgentHost";
import { AgentPool } from "../agent/AgentPool";
import { checkBackends } from "../agent/harness/backendStatus";
import { backendId, createHarness, saveModel } from "../agent/harness/backends";
import { ModelAccess } from "../agent/ModelAccess";
import { createRiocomposerTools } from "../agent/riocomposerTools";
import { createGateway } from "../commands/gateway";
import { screenshotCommand } from "../commands/screenshot";
import { createUiEndpoint } from "../commands/uiEndpoint";
import { ExtensionHost } from "../extensions/ExtensionHost";
import type { LocalFileSystem } from "../fs/LocalFileSystem";
import { checkPath, contractHome, expandHome } from "../fs/paths";
import { McpEndpoint } from "../mcp/McpEndpoint";
import { prompts, renderPrompt } from "../prompts/prompts";
import type { RenderService } from "../render/RenderService";
import { JsonFile } from "../store/JsonFile";
import type { SecretStore } from "../store/SecretStore";
import type { SettingsService } from "../store/SettingsService";
import type { StorageService } from "../store/StorageService";

export type SessionDeps = {
  appVersion: () => string;
  resourcesDir: string;
  preloadPath: string;
  rendererUrl: { url: string } | { file: string };
  fs: LocalFileSystem;
  storage: StorageService;
  secrets: SecretStore;
  settings: SettingsService;
  launchArgs: readonly string[];
  render: RenderService;
};

/**
 * Riocomposer's one session, always rooted at the user's home: the renderer
 * (view), its host server, the agent and the extension host, all configured
 * by `~/.riocomposer`.
 */
export class Session {
  private readonly extensionPrompts = new Map<string, () => void>();
  readonly view: WebContentsView;
  readonly server = new HostServer();
  /** Every command, one way in (ADR 0030). */
  readonly commands = new CommandRouter();
  private mcp: McpEndpoint | undefined;
  private mcpPort = 0;
  readonly agent: AgentPool;
  readonly modelAccess: ModelAccess;
  readonly extensions: ExtensionHost;
  private readonly layoutFile = new JsonFile<Layout>(paths.layout);
  private readonly fsWatches = new Map<string, { dispose(): void }>();
  private watchCounter = 0;
  private disposers: (() => void)[] = [];
  private window: BrowserWindow | undefined;
  private started = false;

  constructor(private readonly deps: SessionDeps) {
    this.view = new WebContentsView({
      webPreferences: {
        preload: deps.preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // A covered window would stop painting HTML clips, freezing the viewport (ADR 0028).
        backgroundThrottling: false,
      },
    });
    this.view.setBackgroundColor("#0a0a0a");
    this.view.webContents.setWindowOpenHandler(({ url }) => {
      void shell.openExternal(url);
      return { action: "deny" };
    });
    this.server.connect(createElectronTransport(this.view.webContents));

    this.modelAccess = new ModelAccess({
      getSettings: () => deps.settings.get(),
      env: process.env,
    });
    const settings = deps.settings.get();
    const agentCwd = settings.agent.cwd ?? homedir();
    this.syncViewPrompts(settings.views);
    this.agent = new AgentPool({
      createHost: (chatId) =>
        new AgentHost({
          cwd: agentCwd,
          createHarness: (emit) =>
            createHarness({
              settings: deps.settings.get(),
              agentDir: paths.agentDir,
              cwd: agentCwd,
              systemPrompt: renderPrompt("agent.base", {
                riocomposer_home: paths.home,
              }),
              modelAccess: this.modelAccess,
              dialogs: this.agentDialogs(),
              env: process.env,
              emit,
            }),
          onEvent: (event) =>
            this.server.emit("agent.event", { chatId, event }),
        }),
    });

    this.extensions = new ExtensionHost({
      paths: this.paths,
      commands: this.commands,
      fs: deps.fs,
      secrets: deps.secrets,
      storage: deps.storage,
      builtins: BUILTIN_EXTENSIONS.map((builtin) => ({
        ...builtin,
        host: builtinHostExtensions[builtin.id],
      })),
      launchArgs: deps.launchArgs,
      render: deps.render,
      promptSecret: (title) =>
        this.server.requestRenderer("dialogs.input", title, { secret: true }),
      notify: (message, level) => {
        this.server
          .requestRenderer("notify", message, level)
          .catch(() => console.log(message));
      },
      onEvent: (extensionId, event, payload) =>
        this.server.emit("extensions.event", { extensionId, event, payload }),
    });

    this.commands.setUi(createUiEndpoint(this.server));
    this.commands.register(
      screenshotCommand(this.server, () =>
        this.view.webContents.isDestroyed() ? undefined : this.view.webContents,
      ),
      "riocomposer",
    );
    this.commands.onDidChange(() =>
      this.server.emit("commands.hostChanged", this.commands.hostCommands()),
    );
    for (const tool of createRiocomposerTools(
      createGateway(this.commands, { kind: "agent", agent: IN_APP_AGENT }),
    )) {
      this.agent.registerTool("riocomposer", tool);
    }

    this.registerHandlers();
  }

  get paths(): RiocomposerPaths {
    return {
      home: this.deps.fs.homeDir,
      riocomposerHome: paths.home,
    };
  }

  /** Shows the session in a (new) window; starts it the first time. */
  async attach(window: BrowserWindow): Promise<void> {
    this.window = window;
    window.contentView.addChildView(this.view);
    const layoutView = () => {
      if (window.isDestroyed()) return;
      const { width, height } = window.getContentBounds();
      this.view.setBounds({ x: 0, y: 0, width, height });
    };
    window.on("resize", layoutView);
    window.on("closed", () => {
      if (this.window === window) this.window = undefined;
    });
    layoutView();
    if (!this.started) await this.start();
    this.view.webContents.focus();
  }

  dispose(): void {
    for (const dispose of this.disposers.splice(0)) dispose();
    for (const watch of this.fsWatches.values()) watch.dispose();
    this.fsWatches.clear();
    void this.mcp?.stop();
    this.mcp = undefined;
    this.extensions.dispose();
    this.agent.dispose();
    if (!this.view.webContents.isDestroyed()) this.view.webContents.close();
  }

  /** Serves Rio's commands over MCP while `mcp.enabled` is on (ADR 0030); a new port restarts it. */
  private async syncMcp(settings: Settings["mcp"]): Promise<void> {
    const port = settings?.port ?? 0;
    const wanted = settings?.enabled === true;
    if (this.mcp && (!wanted || this.mcpPort !== port)) {
      const running = this.mcp;
      this.mcp = undefined;
      await running.stop();
    }
    if (!wanted || this.mcp) return;
    const endpoint = new McpEndpoint({
      router: this.commands,
      file: join(paths.home, "mcp.json"),
      port,
      version: this.deps.appVersion(),
    });
    this.mcp = endpoint;
    this.mcpPort = port;
    try {
      const { url } = await endpoint.start();
      console.log(`Rio's MCP endpoint is listening on ${url}`);
    } catch (error) {
      if (this.mcp === endpoint) this.mcp = undefined;
      console.error("Could not start the MCP endpoint", error);
    }
  }

  /** What settings.json says each view's agent should be told becomes a prompt in the catalog, so it is listed like any other. */
  private syncViewPrompts(views: Settings["views"]): void {
    prompts.replaceSource(
      "settings",
      Object.entries(views?.overrides ?? {}).flatMap(([viewId, override]) =>
        override.agentPrompt?.trim()
          ? [
              {
                id: `settings.view.${viewId}`,
                title: `Your instructions for ${viewId}`,
                description: `Written by you in settings.json under views.overrides.${viewId}.agentPrompt. Part of the agent's system prompt while that widget is on screen.`,
                area: "Your instructions",
                runtime: "in-app" as const,
                placement: "system" as const,
                template: override.agentPrompt,
              },
            ]
          : [],
      ),
    );
  }

  private async start(): Promise<void> {
    this.started = true;
    const promptChanges = prompts.onDidChange(() =>
      this.server.emit("prompts.changed", undefined),
    );
    let backend = backendId(this.deps.settings.get());
    this.disposers.push(
      () => promptChanges.dispose(),
      this.deps.settings.onChange((value) => {
        this.syncViewPrompts(value.views);
        void this.syncMcp(value.mcp);
        if (backendId(value) !== backend) {
          backend = backendId(value);
          void this.agent.reopenAll();
        }
        this.server.emit("settings.changed", value);
      }),
      this.layoutFile.onExternalChange((layout) =>
        this.server.emit("layout.changedOnDisk", layout),
      ),
    );

    const { rendererUrl } = this.deps;
    if ("url" in rendererUrl) {
      void this.view.webContents.loadURL(rendererUrl.url);
    } else {
      void this.view.webContents.loadFile(rendererUrl.file);
    }

    void this.syncMcp(this.deps.settings.get().mcp);
    void this.agent.open(MAIN_CHAT);
    void this.extensions
      .start()
      .catch((error) => console.error("Extensions failed to start", error));
  }

  private agentDialogs() {
    const server = this.server;
    return {
      confirm: (title: string, message?: string) =>
        server.requestRenderer("dialogs.confirm", title, message),
      input: (
        title: string,
        options?: {
          placeholder?: string;
          secret?: boolean;
          signal?: AbortSignal;
        },
      ) => {
        const { signal, ...inputOptions } = options ?? {};
        if (signal?.aborted) return Promise.resolve(undefined);
        const dialogId = randomUUID();
        const cancel = () => {
          void server
            .requestRenderer("dialogs.cancelInput", dialogId)
            .catch(() => {});
        };
        signal?.addEventListener("abort", cancel, { once: true });
        return server
          .requestRenderer("dialogs.input", title, {
            ...inputOptions,
            dialogId,
          })
          .finally(() => signal?.removeEventListener("abort", cancel));
      },
      select: (title: string, options: string[]) =>
        server.requestRenderer("dialogs.select", title, options),
      notify: (message: string, level: "info" | "error") =>
        void server.requestRenderer("notify", message, level).catch(() => {}),
      openExternal: (url: string) => {
        if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      },
    };
  }

  private registerHandlers(): void {
    const { fs, storage, settings } = this.deps;
    const { server, agent, extensions } = this;

    server.handle({
      "app.info": () => ({
        ...this.paths,
        version: this.deps.appVersion(),
        platform: process.platform,
        test: automation.test || undefined,
      }),
      "app.openExternal": (url) => {
        if (/^https?:\/\//.test(url)) void shell.openExternal(url);
      },
      "dialogs.checkPath": (path, options) => checkPath(path, options),
      "dialogs.pickPath": async ({ kind, title, defaultPath }) => {
        const options = {
          title,
          defaultPath: defaultPath ? expandHome(defaultPath) : homedir(),
          properties:
            kind === "folder"
              ? (["openDirectory", "createDirectory"] as const)
              : (["openFile"] as const),
        };
        const result = this.window
          ? await dialog.showOpenDialog(this.window, {
              ...options,
              properties: [...options.properties],
            })
          : await dialog.showOpenDialog({
              ...options,
              properties: [...options.properties],
            });
        const picked = result.filePaths[0];
        return result.canceled || !picked ? undefined : contractHome(picked);
      },

      "fs.readText": (path) => fs.readText(path),
      "fs.writeText": (path, content) => fs.writeText(path, content),
      "fs.stat": (path) => fs.stat(path),
      "fs.readDirectory": (path) => fs.readDirectory(path),
      "fs.mkdir": (path) => fs.mkdir(path),
      "fs.delete": (path, recursive) => fs.delete(path, { recursive }),
      "fs.rename": (from, to) => fs.rename(from, to),
      "fs.watch": (path, recursive) => {
        const watchId = `w${this.watchCounter++}`;
        this.fsWatches.set(
          watchId,
          fs.watch(
            path,
            (change) => server.emit("fs.change", { watchId, change }),
            { recursive },
          ),
        );
        return watchId;
      },
      "fs.unwatch": (watchId) => {
        this.fsWatches.get(watchId)?.dispose();
        this.fsWatches.delete(watchId);
      },
      "fs.thumbnail": async (path, size) => {
        if (process.platform !== "darwin" && process.platform !== "win32") {
          return undefined;
        }
        try {
          const image = await nativeImage.createThumbnailFromPath(path, {
            width: size,
            height: size,
          });
          return image.isEmpty() ? undefined : image.toDataURL();
        } catch {
          return undefined;
        }
      },

      "shell.openPath": async (path) => {
        const error = await shell.openPath(path);
        if (error) throw new Error(error);
      },
      "shell.showItemInFolder": (path) => shell.showItemInFolder(path),
      "shell.quickLook": (path) => {
        if (process.platform !== "darwin" || !this.window) return false;
        this.window.previewFile(path);
        return true;
      },

      "settings.get": () => settings.get(),
      "settings.setTheme": async (themeId) => {
        await settings.update({ theme: themeId });
      },
      "layout.load": () => this.layoutFile.read(),
      "layout.save": (layout) => this.layoutFile.write(layout),
      "storage.get": (scope, key) => storage.get(scope, key),
      "storage.set": (scope, key, value) => storage.set(scope, key, value),

      "agent.open": (chatId, options) => agent.open(chatId, options),
      "agent.close": (chatId) => agent.close(chatId),
      "agent.getState": (chatId) => agent.get(chatId).getState(),
      "agent.getMessages": (chatId) => agent.get(chatId).getMessages(),
      "agent.prompt": (chatId, text, images) =>
        agent.get(chatId).prompt(text, images),
      "agent.steer": (chatId, text, images) =>
        agent.get(chatId).steer(text, images),
      "agent.abort": (chatId) => agent.get(chatId).abort(),
      "agent.setSystemSections": (chatId, sections) =>
        agent.get(chatId).setSystemSections(
          sections.map((s) => ({
            id: s.promptId,
            text: prompts.render(s.promptId, s.values),
          })),
        ),
      "prompts.list": () => prompts.list(),
      "prompts.render": (id, values) => prompts.render(id, values),
      "prompts.register": (definition, extensionId) => {
        this.extensionPrompts.get(definition.id)?.();
        this.extensionPrompts.set(
          definition.id,
          prompts.register(definition, "extension", extensionId),
        );
      },
      "prompts.unregister": (id) => {
        this.extensionPrompts.get(id)?.();
        this.extensionPrompts.delete(id);
      },
      "agent.newSession": (chatId) => agent.get(chatId).newSession(),
      "agent.listSessions": () => agent.listSessions(),
      "agent.switchSession": (chatId, path) =>
        agent.get(chatId).switchSession(path),
      "agent.listModels": () => agent.listModels(),
      "agent.setModel": async (chatId, provider, id) => {
        await agent.get(chatId).setModel(provider, id);
        await settings.update({
          agent: saveModel(settings.get(), { provider, id }),
        });
      },

      "agent.backends": async () => ({
        current: backendId(settings.get()),
        backends: await checkBackends(settings.get()),
      }),
      "agent.selectBackend": async (id) => {
        const current = settings.get().agent ?? {};
        await settings.update({
          agent: { ...current, backend: id as AgentBackendId },
        });
      },
      "agent.connect": (chatId) => agent.get(chatId).connect(),
      "commands.host": () => this.commands.hostCommands(),
      "commands.run": (id, args, caller) => this.commands.run(id, args, caller),

      "extensions.call": (extensionId, method, args) =>
        extensions.call(extensionId, method, args),
    });
  }
}
