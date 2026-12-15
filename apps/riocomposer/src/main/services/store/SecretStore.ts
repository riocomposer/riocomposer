import { safeStorage } from "electron";
import { JsonFile } from "./JsonFile";

/**
 * Secrets encrypted with the OS keychain (Electron safeStorage) and kept in
 * a JSON file. Values never travel to the renderer or the model.
 */
export class SecretStore {
  private file: JsonFile<Record<string, string>>;

  constructor(path: string) {
    this.file = new JsonFile(path);
  }

  async get(key: string): Promise<string | undefined> {
    const encoded = (await this.file.read())?.[key];
    if (!encoded) return undefined;
    const buffer = Buffer.from(encoded, "base64");
    return safeStorage.isEncryptionAvailable()
      ? safeStorage.decryptString(buffer)
      : buffer.toString("utf8");
  }

  async set(key: string, value: string): Promise<void> {
    const data = (await this.file.read()) ?? {};
    const buffer = safeStorage.isEncryptionAvailable()
      ? safeStorage.encryptString(value)
      : Buffer.from(value, "utf8");
    data[key] = buffer.toString("base64");
    await this.file.write(data);
  }

  async delete(key: string): Promise<void> {
    const data = (await this.file.read()) ?? {};
    delete data[key];
    await this.file.write(data);
  }

  async keys(prefix: string): Promise<string[]> {
    return Object.keys((await this.file.read()) ?? {}).filter((key) =>
      key.startsWith(prefix),
    );
  }
}
