import { useSyncExternalStore } from "react";

/** A composition being dragged from the Compositions widget onto the timeline. */
export type PlaceDragState = {
  composition: string;
  /** Seconds the new clip lasts. */
  duration: number;
  x: number;
  y: number;
};

/** Where on the timeline a point is: a track (or none, below or above them) and a time. */
export type DropPoint = { trackId?: string; time: number };

/**
 * The drag of a composition onto the timeline. The two widgets know nothing of
 * each other: the Compositions widget moves the drag, and the timeline says
 * where a point lands, through this store. Pointer events, not HTML drag and
 * drop, which Monaco and iframes swallow (ADR 0025).
 */
class PlaceDrag {
  private state: PlaceDragState | undefined;
  private readonly listeners = new Set<() => void>();
  private target: ((x: number, y: number) => DropPoint | undefined) | undefined;

  get = () => this.state;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(state: PlaceDragState | undefined): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }

  /** The timeline says how a screen point maps to it while it is showing. */
  setTarget(
    target: ((x: number, y: number) => DropPoint | undefined) | undefined,
  ): void {
    this.target = target;
  }

  dropAt(x: number, y: number): DropPoint | undefined {
    return this.target?.(x, y);
  }
}

export const placeDrag = new PlaceDrag();

export const usePlaceDrag = () =>
  useSyncExternalStore(placeDrag.subscribe, placeDrag.get);
