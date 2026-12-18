import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  type Browser,
  type ConsoleMessage,
  chromium,
  type Page,
} from "playwright-core";
import { type FakeModel, type FakeTurn, startFakeModel } from "./fakeModel";
import {
  type Area,
  areaSelector,
  describeTarget,
  isArea,
  locate,
  type Target,
} from "./targets";

/** The app's folder, `apps/riocomposer`, found from this package's place in the repo. */
export const defaultAppDir = (): string =>
  process.env.RIO_APP_DIR ??
  resolve(import.meta.dirname, "../../../apps/riocomposer");

export type LaunchOptions = {
  /** A Rio workspace folder to open. Tests should open a copy (see `copyWorkspace`): opening one writes into it. */
  workspace?: string;
  /** The app's `RIOCOMPOSER_HOME`; a new empty folder by default, so settings and layout start fresh. */
  home?: string;
  /** Written to the home's settings.json before the app starts. */
  settings?: Record<string, unknown>;
  /** Runs `electron-vite dev --watch` (renderer hot reload, the app restarts when main changes) instead of the built `out/`. */
  dev?: boolean;
  /** Runs the agent against a scripted fake model (see `startFakeModel`). */
  fakeModel?: FakeTurn[] | boolean;
  /** RIOCOMPOSER_TEST: no animations, a fixed window. On by default. */
  test?: boolean;
  port?: number;
  env?: Record<string, string>;
  appDir?: string;
  /** How long to wait for the app to come up; dev mode builds first. */
  timeoutMs?: number;
};

export type LogEntry = {
  source: "renderer" | "main";
  level: string;
  text: string;
  at: number;
};

export type IdleResult = { idle: boolean; waitedMs: number; busy: string[] };

export type CommandSummary = {
  id: string;
  title: string;
  description?: string;
  args?: unknown;
  approval?: boolean;
};

export type DragOptions = {
  steps?: number;
  modifiers?: ("Shift" | "Alt" | "Meta" | "Control")[];
};

const freePort = (): Promise<number> =>
  new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      server.close(() =>
        done(typeof address === "object" && address ? address.port : 0),
      );
    });
  });

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const waitForPort = async (port: number, timeoutMs: number) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() > deadline)
      throw new Error(
        `Nothing answered on the debugging port ${port} after ${timeoutMs} ms.`,
      );
    await sleep(250);
  }
};

const isWorkbench = (page: Page) => {
  const url = page.url();
  return (
    url !== "" &&
    !url.includes("render.html") &&
    !url.includes("html-host") &&
    !url.startsWith("devtools:")
  );
};

/**
 * The running Riocomposer app, driven like a person drives it: through the
 * accessibility tree, the mouse and the keyboard, with the command bus and the
 * activity tracker (`(globalThis as RioGlobal).__rio`) to read state and wait (ADR 0029).
 */
export class RioApp {
  private browser: Browser | undefined;
  private current: Page | undefined;
  private readonly logs: LogEntry[] = [];
  private logCursor = 0;

  private constructor(
    readonly port: number,
    readonly home: string | undefined,
    private readonly child: ChildProcess | undefined,
    readonly fakeModel: FakeModel | undefined,
  ) {}

  /** Starts the app with a debugging port and connects to it. */
  static async launch(options: LaunchOptions = {}): Promise<RioApp> {
    const appDir = options.appDir ?? defaultAppDir();
    const port = options.port ?? (await freePort());
    const home = options.home ?? mkdtempSync(join(tmpdir(), "rio-home-"));
    mkdirSync(home, { recursive: true });
    const fake = options.fakeModel
      ? await startFakeModel(
          Array.isArray(options.fakeModel) ? options.fakeModel : [],
        )
      : undefined;
    const settings: Record<string, unknown> = { ...options.settings };
    if (fake)
      settings.agent = {
        ...(settings.agent as object | undefined),
        endpoint: { baseUrl: fake.baseUrl, token: "$RIO_FAKE_MODEL_TOKEN" },
      };
    if (Object.keys(settings).length > 0)
      writeFileSync(
        join(home, "settings.json"),
        JSON.stringify(settings, null, 2),
      );

    const env: Record<string, string | undefined> = {
      ...process.env,
      ...options.env,
      RIOCOMPOSER_HOME: home,
      RIOCOMPOSER_CDP_PORT: String(port),
      RIOCOMPOSER_TEST: options.test === false ? undefined : "1",
      RIO_FAKE_MODEL_TOKEN: fake?.token,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const appArgs = options.workspace
      ? [`--workspace=${resolve(options.workspace)}`]
      : [];
    const require = createRequire(join(appDir, "package.json"));
    const [command, args] = options.dev
      ? [
          join(
            dirname(require.resolve("electron-vite/package.json")),
            "bin/electron-vite.js",
          ),
          ["dev", "--watch", ...(appArgs.length ? ["--", ...appArgs] : [])],
        ]
      : [require("electron") as string, [appDir, ...appArgs]];
    const child = spawn(
      options.dev ? process.execPath : command,
      options.dev ? [command, ...args] : args,
      { cwd: appDir, env, detached: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    const app = new RioApp(port, home, child, fake);
    const capture = (level: string) => (chunk: Buffer) => {
      for (const line of chunk.toString("utf8").split("\n"))
        if (line.trim() && !line.startsWith("DevTools listening"))
          app.logs.push({ source: "main", level, text: line, at: Date.now() });
    };
    child.stdout?.on("data", capture("info"));
    child.stderr?.on("data", capture("error"));
    let exited: string | undefined;
    child.on("exit", (code, signal) => {
      exited = `The app exited (${signal ?? `code ${code}`}).`;
    });
    try {
      await waitForPort(
        port,
        options.timeoutMs ?? (options.dev ? 120_000 : 60_000),
      );
      await app.connect(options.timeoutMs ?? 60_000);
    } catch (error) {
      const tail = app.logs
        .slice(-20)
        .map((l) => l.text)
        .join("\n");
      await app.close();
      throw new Error(
        `${exited ?? (error as Error).message}\nLast output:\n${tail}`,
      );
    }
    return app;
  }

  /** Connects to an app someone else started with `RIOCOMPOSER_CDP_PORT=<port>` (say `npm run dev`). */
  static async attach(port: number, timeoutMs = 30_000): Promise<RioApp> {
    const app = new RioApp(port, undefined, undefined, undefined);
    await waitForPort(port, timeoutMs);
    await app.connect(timeoutMs);
    return app;
  }

  /** The workbench page; reconnects if the app restarted (dev mode does on main-process changes). */
  async page(): Promise<Page> {
    if (this.current && !this.current.isClosed() && this.browser?.isConnected())
      return this.current;
    await waitForPort(this.port, 120_000);
    await this.connect(120_000);
    if (!this.current) throw new Error("The workbench page is gone.");
    return this.current;
  }

  private async connect(timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    this.browser = await chromium.connectOverCDP(
      `http://127.0.0.1:${this.port}`,
    );
    for (;;) {
      for (const context of this.browser.contexts())
        for (const page of context.pages()) {
          if (!isWorkbench(page)) continue;
          const ready = await page
            .evaluate(() => Boolean((globalThis as RioGlobal).__rio))
            .catch(() => false);
          if (ready) {
            this.adopt(page);
            await this.whenIdle({ timeoutMs: 15_000 });
            return;
          }
        }
      if (Date.now() > deadline)
        throw new Error(
          "The workbench did not start (no (globalThis as RioGlobal).__rio).",
        );
      await sleep(250);
    }
  }

  private adopt(page: Page): void {
    this.current = page;
    const push = (level: string, text: string) =>
      this.logs.push({ source: "renderer", level, text, at: Date.now() });
    page.on("console", (message: ConsoleMessage) => {
      const location = message.location();
      push(
        message.type(),
        `${message.text()}${location.url ? ` (${location.url.split("/").pop()}:${location.lineNumber})` : ""}`,
      );
    });
    page.on("pageerror", (error) =>
      push("error", `Uncaught: ${error.stack ?? error.message}`),
    );
    page.on("crash", () => push("error", "The renderer crashed."));
  }

  // --- Looking ---

  /** The accessibility tree, with `[ref=eN]` on each element for `{ ref }` targets. */
  async snapshot(options: { in?: Area | Target; depth?: number } = {}) {
    const page = await this.page();
    const scope = options.in
      ? isArea(options.in)
        ? page.locator(areaSelector(options.in))
        : locate(page, options.in)
      : page.locator("body");
    return scope.ariaSnapshot({ mode: "ai", depth: options.depth });
  }

  /** A PNG of the window, a part, a widget's tab or one element; waits for the screen to settle first. */
  async screenshot(options: { in?: Area | Target; path?: string } = {}) {
    const page = await this.page();
    await this.whenIdle({ timeoutMs: 5000 });
    const area = options.in;
    if (!area) return page.screenshot({ path: options.path });
    if (isArea(area)) {
      const bounds = await page.evaluate(
        (a) => (globalThis as RioGlobal).__rio?.bounds(a),
        area,
      );
      if (!bounds) throw new Error(`${JSON.stringify(area)} is not on screen.`);
      return page.screenshot({ path: options.path, clip: bounds });
    }
    return locate(page, area).screenshot({ path: options.path });
  }

  /** Whether an element is there and visible, and what it says. */
  async inspect(target: Target) {
    const page = await this.page();
    const locator = locate(page, target);
    const count = await locator.count();
    if (count === 0) return { found: 0 };
    const first = locator.first();
    return {
      found: count,
      visible: await first.isVisible(),
      text: (await first.innerText().catch(() => "")).slice(0, 2000),
      box: await first.boundingBox(),
    };
  }

  // --- Acting, as a person does ---

  async click(
    target: Target,
    options: {
      button?: "left" | "right" | "middle";
      count?: number;
      modifiers?: DragOptions["modifiers"];
      /** Where in the element, in pixels from its top left; its centre by default. */
      position?: { x: number; y: number };
    } = {},
  ): Promise<void> {
    const page = await this.page();
    await this.one(page, target).click({
      button: options.button,
      clickCount: options.count,
      modifiers: options.modifiers,
      position: options.position,
      timeout: 5000,
    });
  }

  async hover(target: Target): Promise<void> {
    const page = await this.page();
    await this.one(page, target).hover({ timeout: 5000 });
  }

  /** Replaces the text of an input or editor. */
  async fill(target: Target, text: string): Promise<void> {
    const page = await this.page();
    await this.one(page, target).fill(text, { timeout: 5000 });
  }

  /** Types into whatever has the keyboard. */
  async type(text: string): Promise<void> {
    const page = await this.page();
    await page.keyboard.type(text);
  }

  /** A key or chord, e.g. `Enter`, `Meta+B`, `Shift+ArrowRight`. */
  async press(key: string): Promise<void> {
    const page = await this.page();
    await page.keyboard.press(key);
  }

  /**
   * Presses on `from`, moves in small steps and lets go on `to` (an element,
   * or an offset in pixels), as a hand does: the app sees real pointer events.
   */
  async drag(
    from: Target & { at?: { x: number; y: number } },
    to: Target | { by: { x: number; y: number } },
    options: DragOptions = {},
  ): Promise<void> {
    const page = await this.page();
    const start = await this.pointIn(page, from, from.at);
    const end =
      "by" in to
        ? { x: start.x + to.by.x, y: start.y + to.by.y }
        : await this.pointIn(page, to);
    const steps = options.steps ?? 12;
    for (const key of options.modifiers ?? []) await page.keyboard.down(key);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++)
      await page.mouse.move(
        start.x + ((end.x - start.x) * i) / steps,
        start.y + ((end.y - start.y) * i) / steps,
      );
    await page.mouse.up();
    for (const key of options.modifiers ?? []) await page.keyboard.up(key);
  }

  /** Scrolls the wheel over an element; positive `y` scrolls down. */
  async scroll(
    target: Target,
    delta: { x?: number; y?: number },
    options: { modifiers?: DragOptions["modifiers"] } = {},
  ): Promise<void> {
    const page = await this.page();
    const point = await this.pointIn(page, target);
    await page.mouse.move(point.x, point.y);
    for (const key of options.modifiers ?? []) await page.keyboard.down(key);
    await page.mouse.wheel(delta.x ?? 0, delta.y ?? 0);
    for (const key of options.modifiers ?? []) await page.keyboard.up(key);
  }

  // --- The command bus and state ---

  async commands(filter?: string): Promise<CommandSummary[]> {
    const page = await this.page();
    const all = (await page.evaluate(
      () => (globalThis as RioGlobal).__rio?.commands() ?? [],
    )) as CommandSummary[];
    const needle = filter?.toLowerCase();
    return all
      .filter(
        (c) =>
          !needle ||
          `${c.id} ${c.title} ${c.description ?? ""}`
            .toLowerCase()
            .includes(needle),
      )
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  /** Runs a command as a person would (no approval card), or as the agent with `asAgent`. */
  async run<T = unknown>(
    id: string,
    args?: unknown,
    options: { asAgent?: boolean } = {},
  ): Promise<T> {
    const page = await this.page();
    return (await page.evaluate(
      ([id, args, options]) =>
        (globalThis as RioGlobal).__rio?.run(id, args, options),
      [id, args, options] as const,
    )) as T;
  }

  /** What is on screen: parts, tabs, focus, chats (the `workbench.getState` command). */
  state() {
    return this.run("workbench.getState");
  }

  /** Waits until the screen has caught up: no host calls, frames, playback or agent turns in flight. */
  async whenIdle(
    options: { quietMs?: number; timeoutMs?: number } = {},
  ): Promise<IdleResult> {
    const page = await this.page();
    return (await page.evaluate(
      (o) => (globalThis as RioGlobal).__rio?.whenIdle(o),
      options,
    )) as IdleResult;
  }

  /** Console output, uncaught errors and the main process's output since the last call. */
  takeLogs(options: { all?: boolean; errorsOnly?: boolean } = {}): LogEntry[] {
    const from = options.all ? 0 : this.logCursor;
    this.logCursor = this.logs.length;
    return this.logs
      .slice(from)
      .filter(
        (l) =>
          !options.errorsOnly || l.level === "error" || l.level === "warning",
      );
  }

  async close(): Promise<void> {
    await this.browser?.close().catch(() => {});
    this.browser = undefined;
    if (this.child?.pid && this.child.exitCode === null) {
      try {
        process.kill(-this.child.pid, "SIGTERM");
      } catch {
        this.child.kill("SIGTERM");
      }
      await Promise.race([
        new Promise((done) => this.child?.once("exit", done)),
        sleep(5000),
      ]);
      if (this.child.exitCode === null)
        try {
          process.kill(-this.child.pid, "SIGKILL");
        } catch {
          // already gone
        }
    }
    await this.fakeModel?.close();
  }

  private one(page: Page, target: Target) {
    const locator = locate(page, target);
    return target.nth === undefined ? locator.first() : locator;
  }

  private async pointIn(
    page: Page,
    target: Target,
    at?: { x: number; y: number },
  ) {
    const locator = this.one(page, target);
    await locator.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => {});
    const box = await locator.boundingBox({ timeout: 5000 });
    if (!box) throw new Error(`${describeTarget(target)} is not on screen.`);
    return at
      ? { x: box.x + at.x, y: box.y + at.y }
      : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
}

/** `window.__rio` in the workbench page (`apps/riocomposer/src/renderer/automation.ts`). */
type RioGlobal = {
  __rio?: {
    commands(): unknown[];
    run(id: string, args?: unknown, options?: unknown): Promise<unknown>;
    whenIdle(options?: unknown): Promise<unknown>;
    busy(): string[];
    bounds(
      area: unknown,
    ): { x: number; y: number; width: number; height: number } | undefined;
  };
};
