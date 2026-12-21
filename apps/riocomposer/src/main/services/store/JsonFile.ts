import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, watch } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

/**
 * A JSON document on disk. Writes are atomic, and external edits (by the
 * user or the agent) are reported through `onExternalChange`.
 */
export class JsonFile<T> {
  private lastWritten: string | undefined;
  private watcher: ReturnType<typeof watch> | undefined;

  constructor(readonly path: string) {}

  async read(): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(this.path, "utf8")) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
      if (error instanceof SyntaxError) {
        console.error(
          `Ignoring invalid JSON in ${this.path}: ${error.message}`,
        );
        return undefined;
      }
      throw error;
    }
  }

  async write(value: T): Promise<void> {
    const content = `${JSON.stringify(value, null, 2)}\n`;
    await mkdir(dirname(this.path), { recursive: true });
    const temp = `${this.path}.${randomUUID()}.tmp`;
    await writeFile(temp, content, { flag: "wx" });
    await rename(temp, this.path);
    this.lastWritten = content;
  }

  /**
   * With `createDir: false` a missing parent folder is not created; the
   * file is picked up once someone creates the folder.
   */
  onExternalChange(
    listener: (value: T) => void,
    options: { createDir?: boolean; onDelete?: () => void } = {},
  ): () => void {
    const dir = dirname(this.path);
    if (options.createDir === false && !existsSync(dir)) {
      const parent = dirname(dir);
      if (!existsSync(parent)) return () => {};
      this.watcher = watch(parent, (_event, filename) => {
        if (filename?.toString() !== basename(dir) || !existsSync(dir)) return;
        this.watcher?.close();
        this.watchFile(listener, options.onDelete);
        void this.read().then((value) => {
          if (value !== undefined) listener(value);
        });
      });
      return () => this.watcher?.close();
    }
    mkdirSync(dir, { recursive: true });
    this.watchFile(listener, options.onDelete);
    return () => this.watcher?.close();
  }

  private watchFile(listener: (value: T) => void, onDelete?: () => void): void {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const name = basename(this.path);
    // Watch the directory: atomic writes replace the file, which would
    // detach a watcher placed on the file itself.
    this.watcher = watch(dirname(this.path), (_event, filename) => {
      if (filename?.toString() !== name) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        try {
          const content = await readFile(
            join(dirname(this.path), name),
            "utf8",
          );
          if (content === this.lastWritten) return;
          this.lastWritten = content;
          listener(JSON.parse(content) as T);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            this.lastWritten = undefined;
            onDelete?.();
          }
          // Mid-write or invalid JSON: wait for the next change.
        }
      }, 100);
    });
    this.watcher.once("close", () => clearTimeout(timer));
  }
}
