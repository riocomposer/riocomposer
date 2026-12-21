import {
  type Clip,
  type ClipSpan,
  EASES,
  type Ease,
  type Track,
} from "@riocomposer/timeline";
import {
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@riocomposer/ui";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useState } from "react";
import { editorState, type KeyRef } from "./editorState";
import {
  moveKeyframe,
  type ParamRow,
  type PlacedKey,
  type Resolve,
  setEase,
  toggleKeyframe,
  trackRows,
} from "./keyframeRows";

/** Each ease as a tiny curve from bottom left to top right. */
const EASE_PATH: Record<Ease, string> = {
  linear: "M1 9 L11 1",
  in: "M1 9 C7 9 10 6 11 1",
  out: "M1 9 C2 4 5 1 11 1",
  inOut: "M1 9 C6 9 6 1 11 1",
  hold: "M1 9 H11 V1",
};

export const EaseGlyph = ({ ease }: { ease: Ease }) => (
  <svg viewBox="0 0 12 10" className="size-3" aria-hidden="true">
    <path
      d={EASE_PATH[ease]}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    />
  </svg>
);

/** A keyframe's diamond: `size` in pixels, centred on its moment. */
export const Diamond = ({
  className,
  size = 9,
  ...props
}: React.ComponentProps<"span"> & { size?: number }) => (
  <span
    {...props}
    className={cn("absolute top-1/2 rotate-45", className)}
    style={{
      ...props.style,
      width: size,
      height: size,
      marginLeft: -size / 2,
      marginTop: -size / 2,
    }}
  />
);

/** A drag let go of is `released`: it is still drawn until its edit is on screen. */
type KeyDrag = {
  released?: boolean;
  key: PlacedKey;
  x0: number;
  delta: number;
  pointer: number;
};

export type KeyframeRowProps = {
  row: ParamRow;
  track: Track;
  spans: Record<string, ClipSpan | null>;
  resolve: Resolve;
  px: (t: number) => number;
  zoom: number;
  fps: number;
  time: number;
  selectedKey?: KeyRef;
  nameWidth: number;
  /** The handle that resizes the names column. */
  resizer: ReactNode;
  laneWidth: number;
  /** The last row of its track: it closes the track with a full divider. */
  last: boolean;
  /** Moments a dragged keyframe snaps to besides the row's own keyframes. */
  candidates: number[];
  /** The param's value at the playhead in `clip`, for a new keyframe. */
  valueAt: (clip: Clip, param: string) => unknown;
  /** Resolves once the edit is on screen. */
  setParam: (clipId: string, param: string, value: unknown) => Promise<unknown>;
  focusTimeline: () => void;
};

const same = (a: KeyRef | undefined, k: PlacedKey) =>
  a?.clipId === k.clipId && a.param === k.param && a.index === k.index;

/**
 * One animated param of a track: its keyframes as diamonds (click to select,
 * drag to move), the ease of each move as a glyph to click, and a header that
 * steps between keyframes and adds or removes one at the playhead.
 */
export const KeyframeRow = ({
  row: placedRow,
  track,
  spans,
  resolve,
  px,
  zoom,
  fps,
  time,
  selectedKey,
  nameWidth,
  resizer,
  laneWidth,
  last,
  candidates,
  valueAt,
  setParam,
  focusTimeline,
}: KeyframeRowProps) => {
  const [drag, setDrag] = useState<KeyDrag>();
  const { param } = placedRow;
  const clipOf = (id: string) => track.clips.find((c) => c.id === id);
  const others = (key: PlacedKey) =>
    placedRow.keys.filter((k) => k !== key).map((k) => k.time);
  const moved = (d: KeyDrag) => {
    const clip = clipOf(d.key.clipId);
    const span = spans[d.key.clipId];
    if (!clip || !span) return undefined;
    return {
      clip,
      result: moveKeyframe(
        clip,
        span,
        param,
        d.key.index,
        d.delta,
        [...candidates, ...others(d.key)],
        8 / zoom,
        fps,
        resolve,
      ),
    };
  };

  // While dragging, draw the row as it would be after the drop.
  const live = drag ? moved(drag) : undefined;
  const row =
    live?.result.value && live
      ? (trackRows(
          {
            ...track,
            clips: track.clips.map((c) =>
              c.id === live.clip.id
                ? { ...c, params: { ...c.params, [param]: live.result.value } }
                : c,
            ),
          },
          spans,
          resolve,
        ).find((r) => r.param === param) ?? placedRow)
      : placedRow;
  const isDragged = (k: PlacedKey) =>
    drag !== undefined &&
    k.clipId === drag.key.clipId &&
    k.index === drag.key.index;

  const eps = 0.5 / fps;
  const under = row.keys.find((k) => Math.abs(k.time - time) < eps);
  const previous = [...row.keys].reverse().find((k) => k.time < time - eps);
  const next = row.keys.find((k) => k.time > time + eps);
  const target = track.clips.find((c) => {
    const s = spans[c.id];
    return s && time >= s.start && time < s.end;
  });
  const targetSpan = target && spans[target.id];

  const segments = row.keys.flatMap((k, i) => {
    const before = row.keys[i - 1];
    return before && before.clipId === k.clipId
      ? [{ from: before, to: k, ease: k.ease ?? "linear" }]
      : [];
  });

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring a border and padding to a timeline row; the group only names the row
    <div className="flex h-5" role="group" aria-label={`${param} keyframes`}>
      <div
        className={cn(
          "sticky left-0 z-[16] flex shrink-0 items-center gap-0.5 border-r border-b bg-card pr-1 pl-6 text-[11px] text-muted-foreground",
          !last && "border-b-border/40",
        )}
        style={{ width: nameWidth }}
      >
        {resizer}
        <span className="flex-1 truncate" title={param}>
          {param}
        </span>
        <button
          type="button"
          className="rounded p-px hover:bg-accent disabled:opacity-30"
          disabled={!previous}
          title="Previous keyframe"
          aria-label={`Previous ${param} keyframe`}
          onClick={() => previous && editorState.seek(previous.time)}
        >
          <ChevronLeft className="size-3" />
        </button>
        <button
          type="button"
          className="relative size-4 rounded hover:bg-accent disabled:opacity-30"
          disabled={!target || !targetSpan || row.driven.length > 0}
          aria-label={`${under ? "Remove" : "Add"} a ${param} keyframe at the playhead`}
          title={
            under
              ? "Remove the keyframe at the playhead"
              : target
                ? `Add a keyframe at the playhead to "${target.id}"`
                : "No clip on this track at the playhead"
          }
          onClick={() => {
            if (!target || !targetSpan) return;
            setParam(
              target.id,
              param,
              toggleKeyframe(
                target,
                targetSpan,
                param,
                time,
                valueAt(target, param),
                fps,
                resolve,
              ),
            );
          }}
        >
          <Diamond
            size={7}
            className={cn(
              "left-1/2 border border-current",
              under && "bg-highlight border-highlight",
            )}
          />
        </button>
        <button
          type="button"
          className="rounded p-px hover:bg-accent disabled:opacity-30"
          disabled={!next}
          title="Next keyframe"
          aria-label={`Next ${param} keyframe`}
          onClick={() => next && editorState.seek(next.time)}
        >
          <ChevronRight className="size-3" />
        </button>
      </div>
      <div
        className={cn("relative border-b", !last && "border-b-border/40")}
        style={{ width: laneWidth }}
        onPointerDown={(e) => {
          if (e.target !== e.currentTarget) return;
          editorState.selectKey(undefined);
          const left = e.currentTarget.getBoundingClientRect().left;
          editorState.seek((e.clientX - left) / zoom);
        }}
      >
        {row.driven.map((d) => (
          <span
            key={d.clipId}
            className="absolute top-1 bottom-1 overflow-hidden whitespace-nowrap rounded-sm border border-highlight/40 px-1 text-[10px] text-highlight leading-3"
            style={{
              left: px(d.start),
              width: Math.max(4, px(d.end - d.start)),
              backgroundImage:
                "repeating-linear-gradient(135deg, transparent 0 4px, color-mix(in oklab, var(--highlight) 18%, transparent) 4px 8px)",
            }}
            title={`"${param}" of ${d.clipId} has no keyframes: it is driven by ${d.label}.`}
          >
            {d.label}
          </span>
        ))}
        {segments.map(({ from, to, ease }) => {
          const width = px(to.time - from.time);
          const clip = clipOf(to.clipId);
          return (
            <span
              key={`${to.clipId}:${to.index}`}
              className="absolute top-0 bottom-0"
              style={{ left: px(from.time), width }}
            >
              <span
                className={cn(
                  "absolute top-1/2 right-0 left-0 border-muted-foreground/50 border-t",
                  ease === "hold" && "border-dashed",
                )}
              />
              {width >= 28 && clip && !drag && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-sm bg-card px-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      title={`Ease into this keyframe: ${ease}. Click to change.`}
                      onPointerDown={(e) => e.stopPropagation()}
                    >
                      <EaseGlyph ease={ease} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="min-w-0">
                    {EASES.map((option) => (
                      <DropdownMenuItem
                        key={option}
                        className={cn(
                          "gap-2 text-xs",
                          option === ease && "text-highlight",
                        )}
                        onSelect={() =>
                          setParam(
                            clip.id,
                            param,
                            setEase(clip, param, to.index, option),
                          )
                        }
                      >
                        <EaseGlyph ease={option} />
                        {option}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </span>
          );
        })}
        {/* Diamonds keep their keys while one is dragged, so the dragged one keeps the pointer. */}
        {placedRow.keys.map((k) => {
          const selected = drag ? isDragged(k) : same(selectedKey, k);
          const at = isDragged(k) && live ? live.result.time : k.time;
          return (
            <Diamond
              key={`${k.clipId}:${k.index}`}
              role="button"
              tabIndex={-1}
              aria-label={`${param} keyframe of ${k.clipId} at ${Number(at.toFixed(3))}s`}
              aria-pressed={selected}
              title={`${k.clipId} · ${param} at ${Number(at.toFixed(3))}s. Drag to move; Delete removes it.`}
              className={cn(
                "z-[1] cursor-grab border",
                selected
                  ? "border-highlight bg-highlight"
                  : "border-foreground/60 bg-muted-foreground hover:bg-foreground",
                drag && "cursor-grabbing",
              )}
              style={{ left: px(at) }}
              onPointerDown={(e) => {
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                focusTimeline();
                editorState.selectKey({
                  clipId: k.clipId,
                  param,
                  index: k.index,
                });
                editorState.seek(k.time);
                setDrag({
                  key: k,
                  x0: e.clientX,
                  delta: 0,
                  pointer: e.pointerId,
                });
              }}
              onPointerMove={(e) => {
                if (drag && !drag.released && e.pointerId === drag.pointer)
                  setDrag({ ...drag, delta: (e.clientX - drag.x0) / zoom });
              }}
              onPointerUp={(e) => {
                if (!drag || drag.released || e.pointerId !== drag.pointer)
                  return;
                const done = moved(drag);
                if (!done?.result.value) return setDrag(undefined);
                const released = { ...drag, released: true };
                setDrag(released);
                const { value } = done.result;
                const span = spans[done.clip.id];
                const index = value.keyframes.findIndex((each) => {
                  const t =
                    typeof each.t === "number"
                      ? (span?.start ?? 0) + each.t
                      : resolve(each.t);
                  return (
                    t !== undefined &&
                    Math.abs(t - done.result.time) < 0.5 / fps
                  );
                });
                void setParam(done.clip.id, param, value).then(() =>
                  setDrag((d) => (d === released ? undefined : d)),
                );
                editorState.selectKey({
                  clipId: done.clip.id,
                  param,
                  index: Math.max(0, index),
                });
                editorState.seek(done.result.time);
              }}
            />
          );
        })}
      </div>
    </div>
  );
};
