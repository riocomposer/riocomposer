import { join } from "node:path";
import { JsonFile } from "./JsonFile";

/** Per-scope (usually per-extension) key/value storage, one JSON file each. */
export class StorageService {
  private files = new Map<string, JsonFile<Record<string, unknown>>>();

  constructor(private readonly dir: string) {}

  async get(scope: string, key: string): Promise<unknown> {
    return (await this.file(scope).read())?.[key];
  }

  async set(scope: string, key: string, value: unknown): Promise<void> {
    const file = this.file(scope);
    const data = (await file.read()) ?? {};
    if (value === undefined) {
      delete data[key];
    } else {
      data[key] = value;
    }
    await file.write(data);
  }

  private file(scope: string): JsonFile<Record<string, unknown>> {
    const safe = scope.replace(/[^\w.-]/g, "_");
    let file = this.files.get(safe);
    if (!file) {
      file = new JsonFile(join(this.dir, `${safe}.json`));
      this.files.set(safe, file);
    }
    return file;
  }
}
