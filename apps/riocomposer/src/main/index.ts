import { existsSync } from "node:fs";
import { join } from "node:path";
import { app, BrowserWindow, protocol } from "electron";
import { FILE_PROTOCOL } from "../common/fileUrl";
import { installApplicationMenu } from "./menu";
import { paths } from "./paths";
import { handleFileRequest } from "./services/fs/fileProtocol";
import { LocalFileSystem } from "./services/fs/LocalFileSystem";
import { Session } from "./services/session/Session";
import { SecretStore } from "./services/store/SecretStore";
import { SettingsService } from "./services/store/SettingsService";
import { StorageService } from "./services/store/StorageService";
import { adoptLoginShellEnv } from "./shellEnv";

adoptLoginShellEnv();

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

/** The window is only a frame: the session's renderer is a view inside it. */
const createWindow = (): BrowserWindow => {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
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

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

main().catch((error) => {
  console.error("Riocomposer failed to start", error);
  app.quit();
});
