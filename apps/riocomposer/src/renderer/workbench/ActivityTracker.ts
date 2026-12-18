import type { ActivityApi } from "@riocomposer/sdk";

export type IdleResult = {
  idle: boolean;
  waitedMs: number;
  /** What was still going on when the wait gave up. */
  busy: string[];
};

export type WhenIdleOptions = {
  /** How long nothing must have happened, for work that starts a moment after the last ended (a file watcher's debounce). */
  quietMs?: number;
  timeoutMs?: number;
  /** Work to leave out, by the start of its label, e.g. `agent` when the agent itself asks. */
  ignore?: string[];
};

const nextFrame = () =>
  new Promise<void>((done) => {
    if (typeof requestAnimationFrame === "function")
      requestAnimationFrame(() => done());
    else setTimeout(done, 16);
  });

/**
 * Counts the work the screen is still catching up on (host calls in flight,
 * frames being drawn, playback, a running agent), so screenshots and tests
 * can wait for the screen to settle instead of sleeping (ADR 0029).
 */
export class ActivityTracker implements ActivityApi {
  private readonly pending = new Map<number, string>();
  private nextId = 0;
  private lastChange = 0;
  private readonly waiters = new Set<() => void>();

  constructor(private readonly now: () => number = () => performance.now()) {}

  begin(label: string): { dispose(): void } {
    const id = this.nextId++;
    this.pending.set(id, label);
    this.changed();
    let done = false;
    return {
      dispose: () => {
        if (done) return;
        done = true;
        this.pending.delete(id);
        this.changed();
      },
    };
  }

  async track<T>(label: string, work: Promise<T>): Promise<T> {
    const token = this.begin(label);
    try {
      return await work;
    } finally {
      token.dispose();
    }
  }

  busy(ignore: string[] = []): string[] {
    return [
      ...new Set(
        [...this.pending.values()].filter(
          (label) => !ignore.some((prefix) => label.startsWith(prefix)),
        ),
      ),
    ];
  }

  async whenIdle(options: WhenIdleOptions = {}): Promise<IdleResult> {
    const { quietMs = 150, timeoutMs = 10_000, ignore = [] } = options;
    const started = this.now();
    const deadline = started + timeoutMs;
    for (;;) {
      const now = this.now();
      const quietFor = now - this.lastChange;
      const busy = this.busy(ignore).length > 0;
      if (!busy && quietFor >= quietMs) {
        // Let React commit and the browser paint what the work produced.
        await nextFrame();
        await nextFrame();
        if (this.busy(ignore).length === 0)
          return { idle: true, waitedMs: this.now() - started, busy: [] };
        continue;
      }
      if (now >= deadline)
        return {
          idle: false,
          waitedMs: now - started,
          busy: this.busy(ignore),
        };
      const wait = !busy
        ? Math.min(quietMs - quietFor, deadline - now)
        : deadline - now;
      await new Promise<void>((done) => {
        const wake = () => {
          clearTimeout(timer);
          this.waiters.delete(wake);
          done();
        };
        const timer = setTimeout(wake, Math.max(1, wait));
        this.waiters.add(wake);
      });
    }
  }

  private changed(): void {
    this.lastChange = this.now();
    for (const wake of [...this.waiters]) wake();
  }
}
