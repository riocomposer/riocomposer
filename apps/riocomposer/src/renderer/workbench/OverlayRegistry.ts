import type { OverlayDefinition, UiContext } from "@riocomposer/sdk";
import { type Disposable, Emitter, toDisposable } from "@riocomposer/ui";

export type RegisteredOverlay = OverlayDefinition & {
  extensionId: string;
  /** The contributing extension's context, handed to the overlay as `ctx`. */
  ctx: UiContext;
};

/** Floating boxes above the views. Registering an id again shadows the earlier one until it is disposed. */
export class OverlayRegistry {
  private overlays = new Map<string, RegisteredOverlay[]>();
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;
  private version = 0;

  register(
    overlay: OverlayDefinition,
    extensionId: string,
    ctx: UiContext,
  ): Disposable {
    const entry: RegisteredOverlay = { ...overlay, extensionId, ctx };
    const stack = this.overlays.get(overlay.id) ?? [];
    stack.push(entry);
    this.overlays.set(overlay.id, stack);
    this.bump();
    return toDisposable(() => {
      const current = this.overlays.get(overlay.id);
      if (!current) return;
      const index = current.indexOf(entry);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.overlays.delete(overlay.id);
      this.bump();
    });
  }

  getAll(): RegisteredOverlay[] {
    return [...this.overlays.values()]
      .map((stack) => stack.at(-1))
      .filter((overlay): overlay is RegisteredOverlay => Boolean(overlay));
  }

  getVersion(): number {
    return this.version;
  }

  private bump(): void {
    this.version++;
    this.changed.fire();
  }
}
