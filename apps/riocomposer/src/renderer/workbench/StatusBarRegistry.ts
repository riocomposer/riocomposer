import type { StatusItemDefinition, UiContext } from "@riocomposer/sdk";
import { type Disposable, Emitter, toDisposable } from "@riocomposer/ui";

export type RegisteredStatusItem = StatusItemDefinition & {
  extensionId: string;
  /** The contributing extension's context, handed to the item as `ctx`. */
  ctx: UiContext;
};

/**
 * Items of the status bar. Re-registering an id shadows the earlier item, so
 * a user extension can replace a built-in one.
 */
export class StatusBarRegistry {
  private items = new Map<string, RegisteredStatusItem[]>();
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  private version = 0;

  register(
    item: StatusItemDefinition,
    extensionId: string,
    ctx: UiContext,
  ): Disposable {
    const entry: RegisteredStatusItem = { ...item, extensionId, ctx };
    const stack = this.items.get(item.id) ?? [];
    stack.push(entry);
    this.items.set(item.id, stack);
    this.bump();
    return toDisposable(() => {
      const current = this.items.get(item.id);
      if (!current) return;
      const index = current.indexOf(entry);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.items.delete(item.id);
      this.bump();
    });
  }

  /** The visible items of one end, in order. */
  getAll(alignment?: "left" | "right"): RegisteredStatusItem[] {
    return [...this.items.values()]
      .map((stack) => stack.at(-1))
      .filter((item): item is RegisteredStatusItem => Boolean(item))
      .filter((item) => !alignment || (item.alignment ?? "right") === alignment)
      .map((item, index) => ({ item, index }))
      .sort(
        (a, b) =>
          (a.item.priority ?? 0) - (b.item.priority ?? 0) || a.index - b.index,
      )
      .map(({ item }) => item);
  }

  getVersion(): number {
    return this.version;
  }

  private bump(): void {
    this.version++;
    this.changed.fire();
  }
}
