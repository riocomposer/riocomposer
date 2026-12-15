import type { Disposable } from "./disposable";

export type FileType = "file" | "directory" | "symlink" | "other";

export type FileStat = {
  type: FileType;
  size: number;
  mtimeMs: number;
};

export type DirectoryEntry = {
  name: string;
  path: string;
  type: FileType;
  /** Last modification; pass it to `resourceUrl` so a changed file reloads. Absent if it couldn't be read. */
  mtimeMs?: number;
};

export type FileChange = {
  type: "created" | "changed" | "deleted";
  path: string;
};

/**
 * The file system Riocomposer runs on. Paths are absolute and POSIX-style. Today
 * it is the local disk; a remote/virtual implementation can be swapped in
 * without changing extensions.
 */
export type FileSystem = {
  readonly homeDir: string;
  readText(path: string): Promise<string>;
  writeText(path: string, content: string): Promise<void>;
  stat(path: string): Promise<FileStat | undefined>;
  readDirectory(path: string): Promise<DirectoryEntry[]>;
  mkdir(path: string): Promise<void>;
  delete(path: string, options?: { recursive?: boolean }): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  watch(
    path: string,
    listener: (change: FileChange) => void,
    options?: { recursive?: boolean },
  ): Disposable;
};
