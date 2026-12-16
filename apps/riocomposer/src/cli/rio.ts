import { basename, relative, resolve, sep } from "node:path";
import {
  checkWorkspace,
  createProject,
  createWorkspace,
  findWorkspaceRoot,
  formatTimeline,
  type LoadedWorkspace,
  loadProject,
  loadWorkspace,
} from "@riocomposer/engine";
import {
  type Diagnostic,
  evaluate,
  formatDiagnostic,
} from "@riocomposer/timeline";

export const HEADLESS_COMMANDS = ["new", "check", "timeline", "help"];

const HELP = `rio — the Rio video editor

  rio [folder]                       open the app (on a workspace folder)
  rio new workspace <dir> [--name N] create a workspace
  rio new project <name>             create a project in the current workspace
        [--width 1920 --height 1080 --fps 30 --workspace <dir>]
  rio check [path] [--json]          check a workspace or one project; exits 1 on errors
  rio timeline [project] [--at <s>]  print a project's timeline, or what is on screen at <s>
        [--json --workspace <dir>]

Options for check and timeline: --no-modules skips running workspace module code.`;

type Parsed = { positional: string[]; flags: Record<string, string | true> };

const parseArgs = (args: string[]): Parsed => {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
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
      ["name", "width", "height", "fps", "workspace", "at"].includes(key) &&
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
  io: { cwd: string; out: (s: string) => void; err: (s: string) => void } = {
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
                  ? evaluate(timeline, at, { fps: file.fps, resolved })
                  : undefined,
              diagnostics: project.diagnostics,
            },
            null,
            2,
          ),
        );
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
