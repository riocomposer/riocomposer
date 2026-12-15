import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";

export const expandHome = (path: string, home = homedir()): string => {
  if (path === "~") return home;
  return path.startsWith("~/") ? `${home}${path.slice(1)}` : path;
};

/** Keeps the config portable: a path inside the home folder is stored as `~/…`. */
export const contractHome = (path: string, home = homedir()): string => {
  if (path === home) return "~";
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path;
};

export type PathCheck = { ok: boolean; message: string };

const statOf = (path: string) => {
  try {
    return statSync(path);
  } catch {
    return undefined;
  }
};

export const checkPath = (
  input: string,
  options: { kind: "folder" | "file"; mustExist: boolean },
  home = homedir(),
): PathCheck => {
  const path = expandHome(input.trim(), home);
  const noun = options.kind === "folder" ? "Folder" : "File";
  const stat = statOf(path);
  if (stat) {
    if (options.kind === "folder" && !stat.isDirectory()) {
      return { ok: false, message: "That is a file, not a folder." };
    }
    if (options.kind === "file" && !stat.isFile()) {
      return { ok: false, message: "That is a folder, not a file." };
    }
    if (options.kind === "folder") {
      const count = readdirSync(path).length;
      return {
        ok: true,
        message: `${noun} found (${count} ${count === 1 ? "item" : "items"}).`,
      };
    }
    return { ok: true, message: `${noun} found.` };
  }
  if (!options.mustExist && statOf(dirname(path))?.isDirectory()) {
    return {
      ok: true,
      message: `${noun} does not exist yet; it will be created.`,
    };
  }
  return { ok: false, message: `${noun} not found.` };
};
