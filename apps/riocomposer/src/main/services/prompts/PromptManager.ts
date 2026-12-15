import type { PromptDefinition, PromptInfo } from "@riocomposer/sdk";

type Listener = () => void;

const PLACEHOLDER = /\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g;

export class UnknownPromptError extends Error {}

/**
 * The one place prompts exist. Every instruction given to an agent or a model
 * is a definition registered here; code asks for a prompt by id and only fills
 * in data. Nothing else may put wording in front of a model, so what is
 * listed here is everything that shapes them.
 */
export class PromptManager {
  private readonly entries = new Map<string, PromptInfo>();
  private readonly listeners = new Set<Listener>();

  constructor(builtin: PromptDefinition[] = []) {
    for (const definition of builtin) this.add(definition, "builtin");
  }

  /** Prompts from settings.json are the user's own words and are used as written, braces and all. */
  /** Registers a prompt; the returned function removes it. Ids are unique. */
  register(
    definition: PromptDefinition,
    source: PromptInfo["source"],
    owner?: string,
  ): () => void {
    this.add(definition, source, owner);
    this.changed();
    return () => {
      if (this.entries.get(definition.id)?.source === source) {
        this.entries.delete(definition.id);
        this.changed();
      }
    };
  }

  /** Replaces every prompt of a source, e.g. the ones settings.json defines. */
  replaceSource(source: PromptInfo["source"], definitions: PromptDefinition[]) {
    for (const [id, entry] of this.entries) {
      if (entry.source === source) this.entries.delete(id);
    }
    for (const definition of definitions) this.add(definition, source);
    this.changed();
  }

  list(): PromptInfo[] {
    return [...this.entries.values()].sort(
      (a, b) => a.area.localeCompare(b.area) || a.title.localeCompare(b.title),
    );
  }

  get(id: string): PromptInfo | undefined {
    return this.entries.get(id);
  }

  onDidChange(listener: Listener): { dispose(): void } {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  /**
   * The prompt with its data filled in. Strict on purpose: a variable the
   * wording does not declare, or one that is missing, is a bug, not a blank.
   * Filled-in data is never scanned again, so it may contain anything.
   */
  render(id: string, values: Record<string, string> = {}): string {
    const entry = this.entries.get(id);
    if (!entry) throw new UnknownPromptError(`There is no prompt "${id}".`);
    if (entry.source === "settings") return entry.template;
    const declared = new Set(entry.variables.map((v) => v.name));
    const unknown = Object.keys(values).filter((name) => !declared.has(name));
    if (unknown.length > 0) {
      throw new Error(
        `Prompt "${id}" has no variable ${unknown.map((n) => `"${n}"`).join(", ")}.`,
      );
    }
    return entry.template.replace(PLACEHOLDER, (_, name: string) => {
      const value = values[name];
      if (value === undefined) {
        throw new Error(`Prompt "${id}" needs the variable "${name}".`);
      }
      return value;
    });
  }

  private add(
    definition: PromptDefinition,
    source: PromptInfo["source"],
    owner?: string,
  ) {
    if (this.entries.has(definition.id)) {
      throw new Error(`The prompt "${definition.id}" already exists.`);
    }
    const variables = definition.variables ?? [];
    const declared = new Set(variables.map((v) => v.name));
    const used = new Set(
      [...definition.template.matchAll(PLACEHOLDER)].map((m) => m[1] ?? ""),
    );
    for (const name of source === "settings" ? [] : used) {
      if (!declared.has(name)) {
        throw new Error(
          `Prompt "${definition.id}" uses {{${name}}} without declaring it.`,
        );
      }
    }
    this.entries.set(definition.id, {
      ...definition,
      variables,
      source,
      owner,
    });
  }

  private changed() {
    for (const listener of this.listeners) listener();
  }
}
