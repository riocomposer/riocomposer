export type Disposable = { dispose(): void };

export const toDisposable = (dispose: () => void): Disposable => {
  let disposed = false;
  return {
    dispose: () => {
      if (disposed) return;
      disposed = true;
      dispose();
    },
  };
};

export const combineDisposables = (...disposables: Disposable[]): Disposable =>
  toDisposable(() => {
    for (const disposable of disposables) disposable.dispose();
  });

/** Collects disposables so a whole scope (e.g. an extension) can be torn down at once. */
export class DisposableStore implements Disposable {
  private items = new Set<Disposable>();
  private disposed = false;

  add<T extends Disposable>(disposable: T): T {
    if (this.disposed) {
      disposable.dispose();
    } else {
      this.items.add(disposable);
    }
    return disposable;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const errors: unknown[] = [];
    for (const item of [...this.items].reverse()) {
      try {
        item.dispose();
      } catch (error) {
        errors.push(error);
      }
    }
    this.items.clear();
    if (errors.length > 0) {
      throw new AggregateError(errors, "Failed to dispose some resources");
    }
  }
}
