import type { UiContext, WidgetDefinition } from "@riocomposer/sdk";
import { type Disposable, Emitter, toDisposable } from "@riocomposer/ui";

export type RegisteredWidget = WidgetDefinition & {
  extensionId: string;
  /** The contributing extension's context, handed to the widget as `ctx`. */
  ctx: UiContext;
};

/**
 * Widget types available to the dock. Re-registering an id shadows the
 * previous definition, so user extensions can override built-in widgets.
 */
export class WidgetRegistry {
  private widgets = new Map<string, RegisteredWidget[]>();
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  private version = 0;

  register(
    widget: WidgetDefinition,
    extensionId: string,
    ctx: UiContext,
  ): Disposable {
    const entry: RegisteredWidget = { ...widget, extensionId, ctx };
    const stack = this.widgets.get(widget.id) ?? [];
    stack.push(entry);
    this.widgets.set(widget.id, stack);
    this.bump();
    return toDisposable(() => {
      const current = this.widgets.get(widget.id);
      if (!current) return;
      const index = current.indexOf(entry);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.widgets.delete(widget.id);
      this.bump();
    });
  }

  get(id: string): RegisteredWidget | undefined {
    return this.widgets.get(id)?.at(-1);
  }

  getAll(): RegisteredWidget[] {
    return [...this.widgets.values()]
      .map((stack) => stack.at(-1))
      .filter((w): w is RegisteredWidget => Boolean(w));
  }

  /** Changes whenever any widget is (un)registered; for useSyncExternalStore. */
  getVersion(): number {
    return this.version;
  }

  private bump(): void {
    this.version++;
    this.changed.fire();
  }
}
