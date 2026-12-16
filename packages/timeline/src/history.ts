import { applyOp, type TimelineOp } from "./ops";
import type { Timeline } from "./schema";

type Entry = { label: string; undo: TimelineOp; redo: TimelineOp };

/** Undo and redo for one timeline, as a stack of inverse operations. */
export class History {
  private readonly done: Entry[] = [];
  private readonly undone: Entry[] = [];

  constructor(private readonly limit = 200) {}

  /** Applies `op`, remembering how to undo it. */
  apply(timeline: Timeline, op: TimelineOp, label: string): Timeline {
    const { timeline: next, inverse } = applyOp(timeline, op);
    this.push({ label, undo: inverse, redo: op });
    return next;
  }

  /** Records a change made elsewhere (a file edited outside Rio) so it can be undone too. */
  recordReplace(before: Timeline, after: Timeline, label: string): void {
    this.push({
      label,
      undo: { op: "replace", timeline: before },
      redo: { op: "replace", timeline: after },
    });
  }

  undo(timeline: Timeline): { timeline: Timeline; label: string } | undefined {
    const entry = this.done.pop();
    if (!entry) return undefined;
    this.undone.push(entry);
    return {
      timeline: applyOp(timeline, entry.undo).timeline,
      label: entry.label,
    };
  }

  redo(timeline: Timeline): { timeline: Timeline; label: string } | undefined {
    const entry = this.undone.pop();
    if (!entry) return undefined;
    this.done.push(entry);
    return {
      timeline: applyOp(timeline, entry.redo).timeline,
      label: entry.label,
    };
  }

  /** Forgets the last change without undoing it, e.g. when it could not be saved. */
  discardLast(): void {
    this.done.pop();
  }

  get canUndo(): boolean {
    return this.done.length > 0;
  }

  get canRedo(): boolean {
    return this.undone.length > 0;
  }

  private push(entry: Entry): void {
    this.done.push(entry);
    if (this.done.length > this.limit) this.done.shift();
    this.undone.length = 0;
  }
}
