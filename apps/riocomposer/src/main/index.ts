import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, protocol } from "electron";
import { runCli } from "../cli/rio";
import { FILE_PROTOCOL } from "../common/fileUrl";
import { automation, WINDOW_SIZE } from "./automation";
import { installApplicationMenu } from "./menu";
import { paths } from "./paths";
import { handleFileRequest } from "./services/fs/fileProtocol";
import { LocalFileSystem } from "./services/fs/LocalFileSystem";
import { RenderService } from "./services/render/RenderService";
import { Session } from "./services/session/Session";
import { SecretStore } from "./services/store/SecretStore";
import { SettingsService } from "./services/store/SettingsService";
import { StorageService } from "./services/store/StorageService";
import { adoptLoginShellEnv } from "./shellEnv";

adoptLoginShellEnv();

// HTML-in-canvas, which draws HTML clips (ADRs 0016, 0028).
app.commandLine.appendSwitch("enable-blink-features", "CanvasDrawElement");
// A covered window would stop painting HTML clips, and the viewport would wait on them (ADR 0028).
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");
// Lets Claude Code and the end-to-end tests drive the app like a person (ADR 0029).
if (automation.cdpPort) {
  app.commandLine.appendSwitch("remote-debugging-port", automation.cdpPort);
  app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1");
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: FILE_PROTOCOL,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

/** Hidden windows on the render page, which draw with the viewport's compositor. */
const createRenderService = () =>
  new RenderService({
    preloadPath: join(import.meta.dirname, "../preload/render.cjs"),
    page: process.env.ELECTRON_RENDERER_URL
      ? { url: `${process.env.ELECTRON_RENDERER_URL}/render.html` }
      : { file: join(import.meta.dirname, "../renderer/render.html") },
  });

/** The window is only a frame: the session's renderer is a view inside it. */
const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: WINDOW_SIZE.width,
    height: WINDOW_SIZE.height,
    ...(automation.test ? { resizable: false, x: 0, y: 0 } : {}),
    minWidth: 720,
    minHeight: 480,
    show: false,
    backgroundColor: "#0a0a0a",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition: { x: 14, y: 13 },
  });
  return window;
};

const main = async () => {
  await app.whenReady();

  // Relative to this file, not app.getAppPath(): the macOS app bundle the CLI
  // creates loads this module from a small stub app elsewhere.
  const resourcesDir = join(import.meta.dirname, "../../resources");
  // In dev the app is the stock Electron.app, which would show Electron's icon.
  const iconPath = join(resourcesDir, "icon.png");
  if (process.platform === "darwin" && existsSync(iconPath)) {
    app.dock?.setIcon(iconPath);
  }
  const rootSettings = new SettingsService(paths.settings);
  await rootSettings.load();
  const secrets = new SecretStore(paths.secrets);

  const session = new Session({
    appVersion: () => app.getVersion(),
    resourcesDir,
    preloadPath: join(import.meta.dirname, "../preload/index.cjs"),
    rendererUrl: process.env.ELECTRON_RENDERER_URL
      ? { url: process.env.ELECTRON_RENDERER_URL }
      : { file: join(import.meta.dirname, "../renderer/index.html") },
    fs: new LocalFileSystem(),
    storage: new StorageService(paths.storage),
    secrets,
    settings: rootSettings,
    launchArgs: process.argv,
    render: createRenderService(),
  });

  installApplicationMenu();

  protocol.handle(FILE_PROTOCOL, handleFileRequest);

  let mainWindow: BrowserWindow | undefined;
  const openWindow = async () => {
    const window = createWindow();
    mainWindow = window;
    window.on("closed", () => {
      if (mainWindow === window) mainWindow = undefined;
    });
    await session.attach(window);
    window.show();
  };
  await openWindow();

  app.on("before-quit", () => session.dispose());
  app.on("activate", () => {
    if (!mainWindow) void openWindow();
  });
};

/** `rio render` and `rio snapshot`: the CLI inside Electron, with no workbench. */
const CLI_ARG = "--rio-cli=";

const runCliMode = async (encoded: string) => {
  app.dock?.hide();
  // Without a listener Electron quits when the render window closes, mid-command.
  app.on("window-all-closed", () => undefined);
  await app.whenReady();
  protocol.handle(FILE_PROTOCOL, handleFileRequest);
  const { args, cwd } = JSON.parse(
    Buffer.from(encoded, "base64url").toString("utf8"),
  ) as { args: string[]; cwd: string };
  const render = createRenderService();
  const tty = process.stderr.isTTY;
  let shown = -1;
  const code = await runCli(args, {
    cwd,
    out: (s) => console.log(s),
    err: (s) => console.error(s),
    render: (request, options) => render.run(request, options),
    progress: (done) => {
      const percent = Math.floor(done * 100);
      if (!tty || percent === shown) return;
      shown = percent;
      process.stderr.write(`\r${percent}%`);
    },
  });
  if (shown >= 0) process.stderr.write("\r\x1b[K");
  // app.exit() does not wait for output still on its way to the terminal.
  await new Promise((done) => process.stdout.write("", done));
  await new Promise((done) => process.stderr.write("", done));
  app.exit(code);
};

const cliArg = process.argv.find((a) => a.startsWith(CLI_ARG));
if (cliArg) {
  runCliMode(cliArg.slice(CLI_ARG.length)).catch((error) => {
    console.error(error);
    app.exit(1);
  });
} else {
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  main().catch((error) => {
    console.error("Riocomposer failed to start", error);
    app.quit();
  });
}
