import type { ApprovalItem, ApprovalRequest } from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";

type Pending = {
  request: ApprovalRequest;
  settle: (accepted: number[]) => void;
};

/**
 * What the agent has asked the user to approve. A request stays until the user
 * answers it or something cancels it (a new message, an abort), and an unanswered
 * request counts as a no: nothing happens without a yes.
 */
export class ApprovalService {
  private pending: Pending[] = [];
  private snapshot: ApprovalRequest[] = [];
  private nextId = 1;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  /** Resolves with the indices of the items the user accepted. */
  request(
    title: string,
    items: ApprovalItem[],
    selectable: boolean,
    from: string,
  ): Promise<number[]> {
    return new Promise((resolve) => {
      this.pending.push({
        request: { id: String(this.nextId++), title, items, selectable, from },
        settle: resolve,
      });
      this.publish();
    });
  }

  list(): ApprovalRequest[] {
    return this.snapshot;
  }

  resolve(id: string, accepted: number[]): void {
    const found = this.pending.find((p) => p.request.id === id);
    if (!found) return;
    this.pending = this.pending.filter((p) => p !== found);
    this.publish();
    found.settle(
      accepted.filter((i) => i >= 0 && i < found.request.items.length),
    );
  }

  cancelAll(from: string): void {
    const all = this.pending.filter((p) => p.request.from === from);
    this.pending = this.pending.filter((p) => p.request.from !== from);
    this.publish();
    for (const p of all) p.settle([]);
  }

  private publish(): void {
    this.snapshot = this.pending.map((p) => p.request);
    this.changed.fire();
  }
}
