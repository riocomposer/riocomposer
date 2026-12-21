import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Settings } from "../../../common/host-contract";
import { defaults, readSettings } from "../../../common/settings";
import { JsonFile } from "./JsonFile";
export const defaultSettings = defaults;

/** Keys from older settings files that no longer mean anything. */
const withoutRemoved = (
  stored: Partial<Settings> | undefined,
): Partial<Settings> | undefined => {
  if (!stored) return stored;
  const { disabledExtensions: _removed, ...rest } =
    stored as Partial<Settings> & {
      disabledExtensions?: unknown;
    };
  const views = rest.views as
    | (Settings["views"] & { custom?: unknown })
    | undefined;
  if (!isObject(views)) return rest;
  const { custom: _custom, overrides, ...viewRest } = views;
  return {
    ...rest,
    views: {
      ...viewRest,
      overrides: Object.fromEntries(
        Object.entries(overrides ?? {}).map(([id, override]) => {
          if (!isObject(override)) return [id, override];
          const { layout: _layout, ...kept } = override as typeof override & {
            layout?: unknown;
          };
          return [id, kept];
        }),
      ),
    },
  };
};

const merge = (input: Partial<Settings> | undefined): Settings => {
  const stored = withoutRemoved(input);
  return mergeSettings(readSettings(stored, "user"));
};

const mergeSettings = (stored: Partial<Settings> | undefined): Settings => ({
  ...defaultSettings,
  ...stored,
  agent: { ...defaultSettings.agent, ...stored?.agent },
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export class SettingsService {
  private file: JsonFile<Partial<Settings>>;
  private explicit: Partial<Settings> = {};
  private current: Settings = defaultSettings;
  private listeners = new Set<(settings: Settings) => void>();
  /** The file exists but could not be read, so saving would replace something unreadable. */
  private unreadable = false;

  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.file = new JsonFile(path);
  }

  async load(): Promise<Settings> {
    const existed = existsSync(this.path);
    const stored = await this.file.read();
    this.unreadable = stored === undefined && existed;
    this.current = merge(stored);
    this.explicit = isObject(stored) ? stored : {};
    // A first start gets a real file, so the Settings view opens on it.
    if (!existed) {
      this.explicit = this.current;
      await this.file.write(this.current);
    }
    this.file.onExternalChange((value) => {
      if (!isObject(value)) return;
      this.explicit = value;
      this.current = merge(value);
      this.notify();
    });
    return this.current;
  }

  get(): Settings {
    return this.current;
  }

  async update(patch: Partial<Settings>): Promise<Settings> {
    if (this.unreadable) {
      copyFileSync(this.path, `${this.path}.invalid-${Date.now()}`);
      this.unreadable = false;
    }
    const next = { ...this.explicit, ...readSettings(patch, "user", true) };
    await this.file.write(next);
    this.explicit = next;
    this.current = merge(next);
    this.notify();
    return this.current;
  }

  onChange(listener: (settings: Settings) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.current);
  }
}
