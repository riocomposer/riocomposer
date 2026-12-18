import { describe, expect, it } from "vitest";
import { ActivityTracker } from "./ActivityTracker";

describe("ActivityTracker", () => {
  it("is idle at once when nothing is going on", async () => {
    const tracker = new ActivityTracker();
    const result = await tracker.whenIdle({ quietMs: 0 });
    expect(result.idle).toBe(true);
  });

  it("waits for tracked work and a quiet moment after it", async () => {
    const tracker = new ActivityTracker();
    let finish = () => {};
    void tracker.track(
      "draw",
      new Promise<void>((done) => {
        finish = done;
      }),
    );
    expect(tracker.busy()).toEqual(["draw"]);
    const waiting = tracker.whenIdle({ quietMs: 30 });
    const started = performance.now();
    setTimeout(() => finish(), 20);
    const result = await waiting;
    expect(result.idle).toBe(true);
    expect(performance.now() - started).toBeGreaterThanOrEqual(45);
  });

  it("gives up after the timeout and says what is still busy", async () => {
    const tracker = new ActivityTracker();
    const playing = tracker.begin("playback");
    const result = await tracker.whenIdle({ timeoutMs: 30 });
    expect(result).toMatchObject({ idle: false, busy: ["playback"] });
    playing.dispose();
    expect((await tracker.whenIdle({ quietMs: 0 })).idle).toBe(true);
  });

  it("leaves out ignored work", async () => {
    const tracker = new ActivityTracker();
    const agent = tracker.begin("agent main");
    const result = await tracker.whenIdle({ quietMs: 0, ignore: ["agent"] });
    expect(result.idle).toBe(true);
    agent.dispose();
  });
});
