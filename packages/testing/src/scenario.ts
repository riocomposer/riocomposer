import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import type { FakeTurn } from "./fakeModel";
import { RioApp } from "./RioApp";
import type { Area, Target } from "./targets";
import { copyWorkspace } from "./workspaceCopy";

type Modifiers = ("Shift" | "Alt" | "Meta" | "Control")[];

/** What to compare a value with: equal (as JSON) or not, contain a string or not. */
type Check = {
  equals?: unknown;
  notEquals?: unknown;
  contains?: string;
  notContains?: string;
};

/**
 * One step of a scenario. The `do` steps are the rio-dev MCP tools (ADR 0029),
 * so what Claude does by hand can be written down as a scenario and replayed.
 */
export type ScenarioStep =
  | {
      do: "click";
      target: Target;
      button?: "left" | "right";
      count?: number;
      modifiers?: Modifiers;
    }
  | { do: "hover"; target: Target }
  | { do: "fill"; target: Target; text: string }
  | { do: "type"; text: string }
  | { do: "press"; key: string }
  | {
      do: "drag";
      from: Target;
      to?: Target;
      by?: { x: number; y: number };
      modifiers?: Modifiers;
    }
  | {
      do: "scroll";
      target: Target;
      x?: number;
      y?: number;
      modifiers?: Modifiers;
    }
  | {
      do: "run";
      command: string;
      args?: unknown;
      asAgent?: boolean;
      /** false: go on at once, e.g. to click OK on the card an agent's call waits on. It must finish by the end. */
      wait?: boolean;
    }
  | { do: "idle"; timeoutMs?: number }
  | { do: "wait"; ms: number }
  | { do: "screenshot"; name: string; in?: Area | Target }
  | { expect: "visible" | "hidden"; target: Target }
  | ({ expect: "text"; target?: Target } & Check)
  | ({
      expect: "command";
      command: string;
      args?: unknown;
      path?: string;
    } & Check)
  | ({ expect: "file"; file: string; path?: string } & Check)
  | ({ expect: "model"; request?: number } & Check)
  | { expect: "noErrors" };

export type Scenario = {
  title: string;
  /** The project to open, in the workspace; by default the folder the scenario sits in. */
  project?: string;
  /** Trusts the workspace first, so its own modules run. */
  trust?: boolean;
  /** Scripted replies for the agent; the agent runs against a fake model. */
  model?: FakeTurn[];
  steps: ScenarioStep[];
};

export type StepResult = {
  step: ScenarioStep;
  ok: boolean;
  ms: number;
  error?: string;
};

export type ScenarioResult = {
  title: string;
  ok: boolean;
  steps: StepResult[];
  /** Screenshots taken by `screenshot` steps, and one at the failure. */
  screenshots: string[];
  /** The accessibility tree when a step failed. */
  failureSnapshot?: string;
  errors: string[];
  outDir: string;
};

/** Reads `a.b.0.c`; a segment `[id=x]` finds, anywhere below, the first object whose `id` is `x`. */
export const readPath = (value: unknown, path?: string): unknown => {
  if (!path) return value;
  let current = value;
  for (const segment of path.split(".")) {
    const find = segment.match(/^\[(\w+)=(.+)\]$/);
    if (find) {
      current = findDeep(current, find[1] as string, find[2] as string);
      continue;
    }
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
};

const findDeep = (value: unknown, key: string, wanted: string): unknown => {
  if (value === null || typeof value !== "object") return undefined;
  if (String((value as Record<string, unknown>)[key]) === wanted) return value;
  for (const child of Object.values(value as object)) {
    const found = findDeep(child, key, wanted);
    if (found !== undefined) return found;
  }
  return undefined;
};

const check = (what: string, actual: unknown, expected: Check) => {
  if ("equals" in expected) {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected.equals);
    if (a !== e) throw new Error(`${what} is ${a}, expected ${e}.`);
  }
  if ("notEquals" in expected) {
    const a = JSON.stringify(actual);
    if (a === JSON.stringify(expected.notEquals))
      throw new Error(`${what} is still ${a}.`);
  }
  const text = typeof actual === "string" ? actual : JSON.stringify(actual);
  if (expected.contains !== undefined && !text?.includes(expected.contains))
    throw new Error(
      `${what} does not contain "${expected.contains}": ${text?.slice(0, 400)}`,
    );
  if (
    expected.notContains !== undefined &&
    text?.includes(expected.notContains)
  )
    throw new Error(
      `${what} contains "${expected.notContains}": ${text?.slice(0, 400)}`,
    );
};

/** Retries an expectation for a while: the screen catches up a moment after the action. */
const eventually = async (attempt: () => Promise<void>, timeoutMs = 4000) => {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      await attempt();
      return;
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((done) => setTimeout(done, 150));
    }
  }
};

const runStep = async (
  app: RioApp,
  step: ScenarioStep,
  ctx: {
    projectDir: string;
    outDir: string;
    screenshots: string[];
    background: { step: ScenarioStep; done: Promise<unknown> }[];
  },
) => {
  if ("do" in step) {
    switch (step.do) {
      case "click":
        return app.click(step.target, step);
      case "hover":
        return app.hover(step.target);
      case "fill":
        return app.fill(step.target, step.text);
      case "type":
        return app.type(step.text);
      case "press":
        return app.press(step.key);
      case "drag": {
        const to = step.to ?? (step.by ? { by: step.by } : undefined);
        if (!to) throw new Error("A drag needs `to` or `by`.");
        return app.drag(step.from, to, { modifiers: step.modifiers });
      }
      case "scroll":
        return app.scroll(step.target, step, { modifiers: step.modifiers });
      case "run": {
        const done = app.run(step.command, step.args, {
          asAgent: step.asAgent,
        });
        if (step.wait === false) {
          done.catch(() => {});
          ctx.background.push({ step, done });
        } else await done;
        return;
      }
      case "idle": {
        const result = await app.whenIdle({ timeoutMs: step.timeoutMs });
        if (!result.idle)
          throw new Error(`Still busy: ${result.busy.join(", ")}.`);
        return;
      }
      case "wait":
        await new Promise((done) => setTimeout(done, step.ms));
        return;
      case "screenshot": {
        const path = join(ctx.outDir, `${step.name}.png`);
        await app.screenshot({ in: step.in, path });
        ctx.screenshots.push(path);
        return;
      }
    }
  }
  await app.whenIdle({ timeoutMs: 5000 });
  switch (step.expect) {
    case "visible":
    case "hidden":
      return eventually(async () => {
        const found = await app.inspect(step.target);
        const visible = Boolean(found.found && found.visible);
        if (visible !== (step.expect === "visible"))
          throw new Error(
            `${JSON.stringify(step.target)} is ${visible ? "visible" : "not visible"}.`,
          );
      });
    case "text":
      return eventually(async () => {
        const text = step.target
          ? (await app.inspect(step.target)).text
          : await app.snapshot();
        check(step.target ? "The element's text" : "The screen", text, step);
      });
    case "command":
      return eventually(async () => {
        const value = await app.run(step.command, step.args);
        check(
          `${step.command}${step.path ? ` at ${step.path}` : ""}`,
          readPath(value, step.path),
          step,
        );
      });
    case "file":
      return eventually(async () => {
        const text = readFileSync(join(ctx.projectDir, step.file), "utf8");
        const value = step.file.endsWith(".json") ? JSON.parse(text) : text;
        check(
          `${step.file}${step.path ? ` at ${step.path}` : ""}`,
          readPath(value, step.path),
          step,
        );
      });
    case "model": {
      const requests = app.fakeModel?.requests ?? [];
      const request = requests.at(step.request ?? -1);
      if (!request) throw new Error("The model got no request.");
      return check("What the model was sent last", request.last, step);
    }
    case "noErrors": {
      // Since the scenario's setup (or the last noErrors): a workspace opened before it was trusted may complain.
      const errors = app
        .takeLogs({ errorsOnly: true })
        .filter((l) => l.level === "error" && l.source === "renderer");
      if (errors.length > 0)
        throw new Error(
          `Errors: ${errors.map((e) => e.text.split("\n")[0]).join(" | ")}`,
        );
    }
  }
};

/**
 * Runs a scenario (a demo project's `scenario.json`) against a fresh app on a
 * copy of its workspace, with a screenshot and the accessibility tree at the
 * first step that fails.
 */
export const runScenario = async (
  file: string,
  options: { outDir?: string; dev?: boolean; keepOpen?: boolean } = {},
): Promise<ScenarioResult & { app?: RioApp }> => {
  const path = resolve(file);
  const scenario = JSON.parse(readFileSync(path, "utf8")) as Scenario;
  const projectDir = dirname(path);
  const project = scenario.project ?? basename(projectDir);
  const workspace = resolve(projectDir, "../..");
  const copy = copyWorkspace(workspace, { projects: [project] });
  const outDir = options.outDir ?? join(tmpdir(), "rio-scenarios", project);
  mkdirSync(outDir, { recursive: true });
  const ctx = {
    projectDir: join(copy, "projects", project),
    outDir,
    screenshots: [] as string[],
    background: [] as { step: ScenarioStep; done: Promise<unknown> }[],
  };
  const results: StepResult[] = [];
  let failureSnapshot: string | undefined;
  const errors: string[] = [];
  const app = await RioApp.launch({
    workspace: copy,
    dev: options.dev,
    fakeModel: scenario.model ?? false,
  });
  try {
    if (scenario.trust) await app.run("rio.trustWorkspace");
    await app.run("rio.selectProject", { name: project });
    await app.whenIdle();
    app.takeLogs();
    for (const step of scenario.steps) {
      const started = Date.now();
      try {
        await runStep(app, step, ctx);
        results.push({ step, ok: true, ms: Date.now() - started });
      } catch (error) {
        results.push({
          step,
          ok: false,
          ms: Date.now() - started,
          error: (error as Error).message.split("\n")[0],
        });
        const shot = join(outDir, "failure.png");
        await app.screenshot({ path: shot }).catch(() => {});
        ctx.screenshots.push(shot);
        failureSnapshot = await app.snapshot().catch(() => undefined);
        if (failureSnapshot)
          writeFileSync(join(outDir, "failure.snapshot.yml"), failureSnapshot);
        break;
      }
    }
    for (const { step, done } of ctx.background) {
      const started = Date.now();
      const failed = await Promise.race([
        done.then(
          () => undefined,
          (error: Error) => error.message.split("\n")[0],
        ),
        new Promise<string>((settle) =>
          setTimeout(() => settle("Never finished."), 15_000),
        ),
      ]);
      if (failed)
        results.push({
          step,
          ok: false,
          ms: Date.now() - started,
          error: failed,
        });
    }
  } finally {
    errors.push(
      ...app
        .takeLogs({ all: true, errorsOnly: true })
        .filter((l) => l.level === "error")
        .map((l) => `${l.source}: ${l.text.split("\n")[0]}`),
    );
    if (!options.keepOpen) await app.close();
  }
  const ok =
    results.length === scenario.steps.length && results.every((r) => r.ok);
  return {
    title: scenario.title,
    ok,
    steps: results,
    screenshots: ctx.screenshots,
    failureSnapshot,
    errors,
    outDir,
    app: options.keepOpen ? app : undefined,
  };
};
