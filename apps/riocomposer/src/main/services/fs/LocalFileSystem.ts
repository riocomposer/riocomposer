import { watch } from "node:fs";
import {
  mkdir,
  readdir,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type {
  DirectoryEntry,
  FileChange,
  FileSystem,
  FileType,
} from "@riocomposer/sdk/host";

const fileType = (entry: {
  isFile(): boolean;
  isDirectory(): boolean;
  isSymbolicLink(): boolean;
}): FileType => {
  if (entry.isFile()) return "file";
  if (entry.isDirectory()) return "directory";
  if (entry.isSymbolicLink()) return "symlink";
  return "other";
};

/** FileSystem backed by the machine's disk. */
export class LocalFileSystem implements FileSystem {
  readonly homeDir = homedir();

  async readText(path: string): Promise<string> {
    return readFile(resolve(path), "utf8");
  }

  async writeText(path: string, content: string): Promise<void> {
    const target = resolve(path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, "utf8");
  }

  async stat(path: string) {
    try {
      const s = await stat(resolve(path));
      return { type: fileType(s), size: s.size, mtimeMs: s.mtimeMs };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      throw error;
    }
  }

  async readDirectory(path: string): Promise<DirectoryEntry[]> {
    const dir = resolve(path);
    const entries = await readdir(dir, { withFileTypes: true });
    const listed = await Promise.all(
      entries.map(async (entry): Promise<DirectoryEntry> => {
        const path = join(dir, entry.name);
        const mtimeMs = await stat(path).then(
          (s) => s.mtimeMs,
          () => undefined,
        );
        return { name: entry.name, path, type: fileType(entry), mtimeMs };
      }),
    );
    return listed.sort((a, b) =>
      a.type === b.type
        ? a.name.localeCompare(b.name)
        : a.type === "directory"
          ? -1
          : 1,
    );
  }

  async mkdir(path: string): Promise<void> {
    await mkdir(resolve(path), { recursive: true });
  }

  async delete(path: string, options?: { recursive?: boolean }): Promise<void> {
    await rm(resolve(path), { recursive: options?.recursive ?? false });
  }

  async rename(from: string, to: string): Promise<void> {
    await rename(resolve(from), resolve(to));
  }

  watch(
    path: string,
    listener: (change: FileChange) => void,
    options?: { recursive?: boolean },
  ) {
    const root = resolve(path);
    const watcher = watch(
      root,
      { recursive: options?.recursive ?? false },
      (eventType, filename) => {
        const changed = filename ? join(root, filename.toString()) : root;
        if (eventType === "change") {
          listener({ type: "changed", path: changed });
          return;
        }
        // "rename" covers both creation and deletion; stat to tell them apart.
        stat(changed).then(
          () => listener({ type: "created", path: changed }),
          () => listener({ type: "deleted", path: changed }),
        );
      },
    );
    watcher.on("error", () => watcher.close());
    return { dispose: () => watcher.close() };
  }
}
