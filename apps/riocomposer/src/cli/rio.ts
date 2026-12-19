import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, extname, relative, resolve, sep } from "node:path";
import {
  checkProject,
  checkWorkspace,
  compositionsOf,
  createProject,
  createWorkspace,
  findWorkspaceRoot,
  formatTimeline,
  type LoadedWorkspace,
  loadProject,
  loadWorkspace,
} from "@riocomposer/engine";
import type {
  RenderOptions,
  RenderRequest,
  RenderResult,
} from "@riocomposer/sdk/host";
import {
  type Diagnostic,
  evaluate,
  formatDiagnostic,
} from "@riocomposer/timeline";
import {
  defaultVideoPath,
  renderProjectOf,
} from "../builtin-extensions/rio/renderJob";
import { runMcpBridge } from "./mcpBridge";

/** Draws frames; only there when the CLI runs inside the app (`rio render`, `rio snapshot`). */
export type CliRenderer = (
  request: RenderRequest,
  options?: RenderOptions,
) => Promise<RenderResult>;

export const HEADLESS_COMMANDS = ["new", "check", "timeline", "mcp", "help"];
/** Commands that draw frames, so they run inside the app's Electron. */
export const RENDER_COMMANDS = ["render", "snapshot"];

const HELP = `rio — the Rio video editor

  rio [folder]                       open the app (on a workspace folder)
  rio new workspace <dir> [--name N] create a workspace
  rio new project <name>             create a project in the current workspace
        [--width 1920 --height 1080 --fps 30 --workspace <dir>]
  rio check [path] [--json]          check a workspace or one project; exits 1 on errors
  rio timeline [project] [--at <s>]  print a project's timeline, or what is on screen at <s>
        [--json --workspace <dir>]
  rio render [project] [-o out.mp4]  render to MP4 (default: <project>/renders/<name>.mp4)
        [--from <s> --to <s> --workspace <dir>]
  rio snapshot [project] --at <s>    save the frame at <s> as a PNG; --at 1,2.5 saves several
        [-o out.png --width <px> --workspace <dir>]

  rio mcp                            an MCP server on stdio for Claude Code and other agents;
                                     it reaches the open app (set "mcp": { "enabled": true })

Options for check, timeline, render and snapshot: --no-modules skips running workspace module code.`;

type Parsed = { positional: string[]; flags: Record<string, string | true> };

const parseArgs = (args: string[]): Parsed => {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "-o") {
      const next = args[i + 1];
      if (next !== undefined) flags.out = next;
      i++;
      continue;
    }
    if (!arg.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const [key, inline] = arg.slice(2).split("=", 2) as [
      string,
      string | undefined,
    ];
    const next = args[i + 1];
    if (inline !== undefined) flags[key] = inline;
    else if (
      [
        "name",
        "width",
        "height",
        "fps",
        "workspace",
        "at",
        "out",
        "from",
        "to",
      ].includes(key) &&
      next !== undefined
    ) {
      flags[key] = next;
      i++;
    } else flags[key] = true;
  }
  return { positional, flags };
};

class CliError extends Error {}

const num = (
  value: string | true | undefined,
  name: string,
): number | undefined => {
  if (value === undefined) return undefined;
  const n = Number(value);
  if (value === true || !Number.isFinite(n))
    throw new CliError(`--${name} needs a number.`);
  return n;
};

const workspaceFrom = async (start: string): Promise<string> => {
  const root = await findWorkspaceRoot(start);
  if (!root)
    throw new CliError(
      `${start} is not inside a Rio workspace. Create one with: rio new workspace <dir>`,
    );
  return root;
};

/** The project named, or the one the current folder is in, or the only one. */
const pickProject = (
  ws: LoadedWorkspace,
  named: string | undefined,
  cwd: string,
): string => {
  if (named) {
    if (!ws.projects.includes(named))
      throw new CliError(
        `There is no project "${named}". Projects: ${ws.projects.join(", ") || "none"}.`,
      );
    return named;
  }
  const inside = relative(resolve(ws.root, "projects"), cwd).split(sep)[0];
  if (inside && !inside.startsWith("..") && ws.projects.includes(inside))
    return inside;
  if (ws.projects.length === 1) return ws.projects[0] as string;
  throw new CliError(
    `Which project? ${ws.projects.join(", ") || "There are none yet: rio new project <name>"}.`,
  );
};

const printDiagnostics = (
  out: (s: string) => void,
  title: string,
  diagnostics: Diagnostic[],
) => {
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  const warnings = diagnostics.filter((d) => d.severity === "warning").length;
  out(
    `${title}: ${errors ? `${errors} error${errors > 1 ? "s" : ""}` : "ok"}${warnings ? `, ${warnings} warning${warnings > 1 ? "s" : ""}` : ""}`,
  );
  for (const d of diagnostics) out(`  ${formatDiagnostic(d)}`);
};

/** Runs a headless `rio` command and returns its exit code. */
export const runCli = async (
  args: string[],
  io: {
    cwd: string;
    out: (s: string) => void;
    err: (s: string) => void;
    render?: CliRenderer;
    progress?: (done: number) => void;
  } = {
    cwd: process.cwd(),
    out: (s) => console.log(s),
    err: (s) => console.error(s),
  },
): Promise<number> => {
  const [command, ...rest] = args;
  const { positional, flags } = parseArgs(rest);
  const runModules = flags["no-modules"] !== true;
  try {
    switch (command) {
      case undefined:
      case "help":
        io.out(HELP);
        return 0;
      case "mcp":
        return await runMcpBridge();
      case "new": {
        const [what, target] = positional;
        if (what === "workspace") {
          if (!target)
            throw new CliError("Usage: rio new workspace <dir> [--name N]");
          const root = resolve(io.cwd, target);
          await createWorkspace(
            root,
            typeof flags.name === "string" ? flags.name : basename(root),
          );
          io.out(
            `Created workspace ${root}\nNext: cd ${target} && rio new project <name>`,
          );
          return 0;
        }
        if (what === "project") {
          if (!target) throw new CliError("Usage: rio new project <name>");
          const root = await workspaceFrom(
            resolve(
              io.cwd,
              typeof flags.workspace === "string" ? flags.workspace : ".",
            ),
          );
          const dir = await createProject(root, target, {
            width: num(flags.width, "width"),
            height: num(flags.height, "height"),
            fps: num(flags.fps, "fps"),
          });
          io.out(`Created project ${dir}`);
          return 0;
        }
        throw new CliError(
          "Usage: rio new workspace <dir> | rio new project <name>",
        );
      }
      case "check": {
        const start = resolve(io.cwd, positional[0] ?? ".");
        const root = await workspaceFrom(start);
        const ws = await loadWorkspace(root, { runModules });
        const inside = relative(resolve(root, "projects"), start).split(sep)[0];
        const only = inside && !inside.startsWith("..") ? inside : undefined;
        const result = await checkWorkspace(ws, only);
        const all = [
          ...result.diagnostics,
          ...result.projects.flatMap((p) => p.diagnostics),
        ];
        if (flags.json) io.out(JSON.stringify(result, null, 2));
        else {
          printDiagnostics(
            io.out,
            `workspace ${ws.file?.name ?? root}`,
            result.diagnostics,
          );
          for (const p of result.projects)
            printDiagnostics(io.out, `project ${p.name}`, p.diagnostics);
        }
        return all.some((d) => d.severity === "error") ? 1 : 0;
      }
      case "timeline": {
        const root = await workspaceFrom(
          resolve(
            io.cwd,
            typeof flags.workspace === "string" ? flags.workspace : ".",
          ),
        );
        const ws = await loadWorkspace(root, { runModules });
        const name = pickProject(ws, positional[0], resolve(io.cwd));
        const project = await loadProject(ws, name);
        const at = num(flags.at, "at");
        if (!flags.json) {
          io.out(formatTimeline(project, at));
          return 0;
        }
        formatTimeline(project);
        const { file, timeline, resolved } = project;
        io.out(
          JSON.stringify(
            {
              project: file,
              markers: resolved?.markers,
              clips: resolved ? Object.fromEntries(resolved.clips) : undefined,
              frame:
                at !== undefined && timeline && file
                  ? evaluate(timeline, at, {
                      fps: file.fps,
                      resolved,
                      compositions: compositionsOf(project),
                    })
                  : undefined,
              diagnostics: project.diagnostics,
            },
            null,
            2,
          ),
        );
        return 0;
      }
      case "render":
      case "snapshot": {
        if (!io.render)
          throw new CliError(
            `rio ${command} draws frames, so it runs inside the app: use the rio command.`,
          );
        const root = await workspaceFrom(
          resolve(
            io.cwd,
            typeof flags.workspace === "string" ? flags.workspace : ".",
          ),
        );
        const ws = await loadWorkspace(root, { runModules });
        const name = pickProject(ws, positional[0], resolve(io.cwd));
        const loaded = await loadProject(ws, name);
        const problems = checkProject(loaded).filter(
          (d) => d.severity !== "info",
        );
        for (const d of problems) io.err(formatDiagnostic(d));
        const project = renderProjectOf(loaded);
        const out = typeof flags.out === "string" ? flags.out : undefined;
        if (command === "render") {
          const path = out ? resolve(io.cwd, out) : defaultVideoPath(loaded);
          const result = await io.render(
            {
              project,
              output: {
                kind: "video",
                path,
                from: num(flags.from, "from"),
                to: num(flags.to, "to"),
              },
            },
            { onProgress: io.progress },
          );
          for (const w of result.warnings) io.err(`warning: ${w}`);
          const seconds = result.ms / 1000;
          io.out(
            `Wrote ${path}: ${result.frames} frames (${(result.frames / project.file.fps).toFixed(2)} s of video, ${result.codec}) in ${seconds.toFixed(1)} s, ${(result.frames / seconds).toFixed(0)} frames/s`,
          );
          return 0;
        }
        const times =
          typeof flags.at === "string"
            ? flags.at.split(",").map((t) => num(t.trim(), "at") as number)
            : [];
        if (!times.length)
          throw new CliError("Usage: rio snapshot [project] --at <seconds>");
        const result = await io.render(
          {
            project,
            output: {
              kind: "frames",
              times,
              maxWidth: num(flags.width, "width"),
            },
          },
          { onProgress: io.progress },
        );
        for (const w of result.warnings) io.err(`warning: ${w}`);
        const pictures = result.pictures ?? [];
        for (const [i, { time, png }] of pictures.entries()) {
          const base = out
            ? resolve(io.cwd, extname(out) ? out : `${out}.png`)
            : `${loaded.dir}/renders/${name}-${time.toFixed(2).replace(".", "_")}s.png`;
          const path =
            out && pictures.length > 1
              ? base.replace(/(\.[^.]+)$/, `-${i + 1}$1`)
              : base;
          await mkdir(dirname(path), { recursive: true });
          await writeFile(path, png);
          io.out(`Wrote ${path} (${time} s)`);
        }
        return 0;
      }
      default:
        throw new CliError(`Unknown command "${command}".\n\n${HELP}`);
    }
  } catch (error) {
    io.err(
      error instanceof CliError
        ? error.message
        : `rio failed: ${(error as Error).stack ?? error}`,
    );
    return error instanceof CliError ? 2 : 1;
  }
};

if (process.argv[1] && /cli\.(js|mjs)$/.test(process.argv[1])) {
  runCli(process.argv.slice(2)).then((code) => process.exit(code));
}
