import type { ExtensionInfo, UiExtension } from "@riocomposer/sdk";
import { DisposableStore } from "@riocomposer/ui";
import { createUiContext } from "./createUiContext";
import type { Workbench } from "./Workbench";

/**
 * Activates the ui halves of the parts of Riocomposer that are compiled into the
 * app. Nothing is loaded from disk, so nothing is hot-reloaded or removed.
 */
export class ExtensionLoader {
  private readonly stores: DisposableStore[] = [];

  constructor(private readonly workbench: Workbench) {}

  async activateBuiltin(
    info: Pick<ExtensionInfo, "id" | "displayName">,
    extension: UiExtension,
  ): Promise<void> {
    const store = new DisposableStore();
    this.stores.push(store);
    try {
      const ctx = createUiContext(this.workbench, { ...info, path: "" }, store);
      const returned = await extension.activate(ctx);
      for (const disposable of returned ?? []) store.add(disposable);
    } catch (error) {
      console.error(`Failed to activate ${info.id}`, error);
    }
  }

  dispose(): void {
    for (const store of this.stores.splice(0)) store.dispose();
  }
}
