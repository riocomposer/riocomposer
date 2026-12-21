import { cpSync, existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The examples repository, a Rio workspace next to this repo, where every feature has a demo project. */
export const examplesDir = (): string =>
  process.env.RIO_EXAMPLES_DIR ??
  resolve(import.meta.dirname, "../../../../riocomposer-examples");

/**
 * Copies a workspace (only the named projects, if given) to a new temporary
 * folder: opening a workspace writes into it, and tests edit what they open.
 */
export const copyWorkspace = (
  source: string,
  options: { projects?: string[] } = {},
): string => {
  const target = mkdtempSync(join(tmpdir(), "rio-ws-"));
  const keep = options.projects && new Set(options.projects);
  for (const entry of readdirSync(source)) {
    if (entry === "node_modules" || entry === ".git") continue;
    if (entry === "projects") {
      for (const project of readdirSync(join(source, "projects"))) {
        if (keep && !keep.has(project)) continue;
        cpSync(
          join(source, "projects", project),
          join(target, "projects", project),
          {
            recursive: true,
            filter: (path) => !path.includes("/renders/"),
          },
        );
      }
      continue;
    }
    cpSync(join(source, entry), join(target, entry), {
      recursive: true,
      filter: (path) =>
        entry !== ".riocomposer" || !path.endsWith(".local.json"),
    });
  }
  if (keep)
    for (const project of keep)
      if (!existsSync(join(target, "projects", project)))
        throw new Error(`No project "${project}" in ${source}.`);
  return target;
};
