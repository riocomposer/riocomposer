/** The seconds the timeline shows when it fits the project: a little room after the end. */
export const visibleSpan = (duration: number): number =>
  Math.max(duration * 1.1, duration + 1, 2);

/** Pixels per second that fit `span` seconds in `width` pixels. */
export const fitZoom = (width: number, span: number): number =>
  Math.max(1, width) / span;

/** Zoom stays between showing the whole project (and half as much again) and 60 pixels a frame. */
export const clampZoom = (zoom: number, fit: number, fps: number): number =>
  Math.min(fps * 60, Math.max(fit / 2, zoom));

/** Dragging the ruler down by `dy` pixels zooms in, up zooms out; a constant drag gives a constant factor. */
export const zoomFromDrag = (zoom0: number, dy: number): number =>
  zoom0 * Math.exp(dy / 80);

/** The scroll that keeps time `t` under `x` pixels from the lane's left edge at the new zoom. */
export const scrollKeeping = (t: number, x: number, zoom: number): number =>
  Math.max(0, t * zoom - x);

const STEPS = [
  1 / 30,
  1 / 10,
  0.25,
  0.5,
  1,
  2,
  5,
  10,
  15,
  30,
  60,
  120,
  300,
  600,
];

/** Seconds between labelled ticks, so labels are at least `minPx` apart. */
export const tickStep = (zoom: number, minPx = 70): number =>
  STEPS.find((step) => step * zoom >= minPx) ?? 1200;

/** A time as minutes:seconds:frames, like an editor's timecode. */
export const timecode = (t: number, fps: number): string => {
  const frame = Math.round(t * fps);
  const whole = Math.floor(frame / fps);
  const f = frame - whole * fps;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(whole / 60))}:${pad(whole % 60)}:${pad(f)}`;
};

/** A tick's label: whole seconds as 1s or 1:05, fractions as 0.5s. */
export const tickLabel = (t: number): string => {
  if (!Number.isInteger(Math.round(t * 1000) / 1000))
    return `${Number(t.toFixed(2))}s`;
  return t >= 60
    ? `${Math.floor(t / 60)}:${String(Math.round(t % 60)).padStart(2, "0")}`
    : `${Math.round(t)}s`;
};
