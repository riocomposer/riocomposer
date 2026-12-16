import { useSyncExternalStore } from "react";

export type EditorSnapshot = {
  project?: string;
  /** The playhead, in seconds, on a frame. */
  time: number;
  playing: boolean;
  selected?: string;
  duration: number;
  fps: number;
  /** The timeline's zoom in pixels per second; undefined fits the whole project. */
  zoom?: number;
};

const snap = (t: number, fps: number) => Math.round(t * fps) / fps;

/**
 * What the Rio widgets share: the playhead, whether it is playing, and the
 * selected clip. Playback keeps real time and lets the viewport drop frames.
 */
class EditorState {
  private snapshot: EditorSnapshot = {
    time: 0,
    playing: false,
    duration: 0,
    fps: 30,
  };
  private readonly listeners = new Set<() => void>();
  private clock?: { startedAt: number; from: number; raf: number };

  get = (): EditorSnapshot => this.snapshot;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(patch: Partial<EditorSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** The project on screen, with its length and frame rate. A new project starts at 0 with nothing selected. */
  setProject(project: string | undefined, duration: number, fps: number): void {
    const s = this.snapshot;
    if (s.project === project && s.duration === duration && s.fps === fps)
      return;
    if (s.project !== project) {
      this.pause();
      this.set({
        project,
        duration,
        fps,
        time: 0,
        selected: undefined,
        zoom: undefined,
      });
    } else this.set({ duration, fps, time: Math.min(s.time, duration) });
  }

  seek(t: number): void {
    const { fps, duration } = this.snapshot;
    const time = snap(
      Math.max(0, Math.min(t, Math.max(duration - 1 / fps, 0))),
      fps,
    );
    if (this.clock)
      this.clock = { ...this.clock, startedAt: performance.now(), from: time };
    this.set({ time });
  }

  step(frames: number): void {
    this.pause();
    this.seek(this.snapshot.time + frames / this.snapshot.fps);
  }

  play(): void {
    if (this.clock) return;
    const { time, duration, fps } = this.snapshot;
    const from = time >= duration - 1 / fps ? 0 : time;
    const tick = () => {
      if (!this.clock) return;
      const t =
        this.clock.from + (performance.now() - this.clock.startedAt) / 1000;
      if (t >= this.snapshot.duration) {
        this.pause();
        this.seek(this.snapshot.duration);
        return;
      }
      this.set({ time: snap(t, this.snapshot.fps) });
      this.clock.raf = requestAnimationFrame(tick);
    };
    this.clock = {
      startedAt: performance.now(),
      from,
      raf: requestAnimationFrame(tick),
    };
    this.set({ playing: true, time: snap(from, fps) });
  }

  pause(): void {
    if (this.clock) cancelAnimationFrame(this.clock.raf);
    this.clock = undefined;
    if (this.snapshot.playing) this.set({ playing: false });
  }

  toggle(): void {
    if (this.snapshot.playing) this.pause();
    else this.play();
  }

  setZoom(zoom: number | undefined): void {
    if (this.snapshot.zoom !== zoom) this.set({ zoom });
  }

  select(clipId: string | undefined): void {
    this.set({ selected: clipId });
  }
}

export const editorState = new EditorState();

export const useEditorState = (): EditorSnapshot =>
  useSyncExternalStore(editorState.subscribe, editorState.get);
