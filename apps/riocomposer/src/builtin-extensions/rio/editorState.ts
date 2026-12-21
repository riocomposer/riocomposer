import { frameAt } from "@riocomposer/timeline";
import { useSyncExternalStore } from "react";
import { defaults } from "../../common/settings";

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
  /** Tracks whose keyframe rows are open on the timeline. */
  openTracks: string[];
  /** The keyframe selected on the timeline: its clip, param and place in the param's keyframes. */
  selectedKey?: KeyRef;
  /** Width of the timeline's column of track names, in pixels; remembered on this computer. */
  namesWidth: number;
};

export type KeyRef = { clipId: string; param: string; index: number };

const NAMES_KEY = "rio.timeline.namesWidth";
export function clearLegacyWidth() {
  try {
    globalThis.localStorage?.removeItem(NAMES_KEY);
  } catch {}
}
const clampNames = (width: number) =>
  Math.round(Math.min(480, Math.max(96, width)));
export const legacyNamesWidth = (): number | undefined => {
  try {
    const stored = Number(globalThis.localStorage?.getItem(NAMES_KEY));
    return stored ? clampNames(stored) : undefined;
  } catch {
    return undefined;
  }
};

/** The start of the frame `t` falls in: rounding up would show, near the end, a frame past the last one. */
const snap = (t: number, fps: number) => frameAt(t, fps) / fps;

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
    openTracks: [],
    namesWidth: defaults.timelineNamesWidth,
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
        openTracks: [],
        selectedKey: undefined,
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
    this.set({ selected: clipId, selectedKey: undefined });
  }

  /** Selects a keyframe, and its clip so the inspector shows it. */
  selectKey(key: KeyRef | undefined): void {
    this.set({
      selectedKey: key,
      selected: key ? key.clipId : this.snapshot.selected,
    });
  }

  setNamesWidth(width: number): void {
    const namesWidth = clampNames(width);
    if (namesWidth === this.snapshot.namesWidth) return;
    this.set({ namesWidth });
  }

  /** Opens or closes the keyframe rows of `tracks`; `open` omitted toggles each. */
  showKeyframes(tracks: string[], open?: boolean): void {
    const next = new Set(this.snapshot.openTracks);
    for (const track of tracks) {
      const shown = open ?? !next.has(track);
      if (shown) next.add(track);
      else next.delete(track);
    }
    this.set({ openTracks: [...next] });
  }
}

export const editorState = new EditorState();

export const useEditorState = (): EditorSnapshot =>
  useSyncExternalStore(editorState.subscribe, editorState.get);
