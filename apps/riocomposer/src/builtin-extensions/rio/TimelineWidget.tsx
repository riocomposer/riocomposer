import type { WidgetProps } from "@riocomposer/sdk";
import type { Clip, ClipSpan, Marker, Time } from "@riocomposer/timeline";
import { cn, ListSkeleton } from "@riocomposer/ui";
import { Flag, Mic } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { editorState, useEditorState } from "./editorState";
import { useProjectModules } from "./rendererModules";
import { type DragMode, dragClip } from "./timelineDrag";
import {
  clampZoom,
  fitZoom,
  scrollKeeping,
  tickLabel,
  tickStep,
  timecode,
  visibleSpan,
  zoomFromDrag,
} from "./timelineView";
import { useRio } from "./useRio";

/** A clip's colours by what its module does: an adjustment (an effect as a clip) is striped. */
const clipLook = (kind: string | undefined, selected: boolean) => {
  if (kind === undefined)
    return {
      className: cn(
        "border-destructive border-dashed",
        selected ? "bg-destructive/30" : "bg-destructive/10",
      ),
    };
  if (kind === "effect")
    return {
      className: selected
        ? "border-success bg-success/30"
        : "border-success/50 bg-success/10 hover:bg-success/20",
      style: {
        backgroundImage:
          "repeating-linear-gradient(135deg, transparent 0 6px, color-mix(in oklab, var(--success) 22%, transparent) 6px 12px)",
      },
    };
  return {
    className: selected
      ? "border-info bg-info/35"
      : "border-info/40 bg-info/15 hover:bg-info/25",
  };
};

/** Width of the column of track names, in pixels. */
const NAMES = 132;

const cueText = (cue: Record<string, unknown> | undefined) =>
  cue
    ? Object.entries(cue)
        .map(
          ([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`,
        )
        .join(" ")
    : "";

const secs = (n: number) => `${Number(n.toFixed(2))}s`;
const timeText = (t: Time) =>
  typeof t === "number"
    ? secs(t)
    : `${t.at}${t.offset ? ` ${t.offset > 0 ? "+" : ""}${t.offset}s` : ""}`;

type Drag = {
  clip: Clip;
  span: ClipSpan;
  mode: DragMode;
  x0: number;
  delta: number;
  pointer: number;
};
type MarkerDrag = {
  marker: Marker;
  t0: number;
  x0: number;
  delta: number;
  pointer: number;
};
/** A press on the ruler: it scrubs or zooms, whichever way the pointer moves first. */
type RulerDrag = {
  pointer: number;
  x0: number;
  y0: number;
  zoom0: number;
  t0: number;
  mode?: "scrub" | "zoom";
};

/**
 * The selected project's timeline. The ruler on top seeks and scrubs, and
 * zooms when dragged up or down; markers have their own row under it; the
 * tracks scroll beneath both, their names pinned on the left.
 */
export const TimelineWidget = ({ ctx }: WidgetProps) => {
  const { state, project, error, run } = useRio(ctx);
  const modules = useProjectModules(ctx, project?.name, project);
  const editor = useEditorState();
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [viewWidth, setViewWidth] = useState(0);
  const [drag, setDrag] = useState<Drag>();
  const [markerDrag, setMarkerDrag] = useState<MarkerDrag>();
  const [ruler, setRuler] = useState<RulerDrag>();
  const [scrollLeft, setScrollLeft] = useState(0);
  /** A scroll to apply once the new zoom has laid out. */
  const pendingScroll = useRef<number | undefined>(undefined);
  const hasProject = Boolean(project);

  useEffect(() => {
    const element = scrollerRef.current;
    if (!element || !hasProject) return;
    const observer = new ResizeObserver(() =>
      setViewWidth(element.clientWidth),
    );
    observer.observe(element);
    setViewWidth(element.clientWidth);
    return () => observer.disconnect();
  }, [hasProject]);

  useLayoutEffect(() => {
    if (pendingScroll.current === undefined || !scrollerRef.current) return;
    scrollerRef.current.scrollLeft = pendingScroll.current;
    pendingScroll.current = undefined;
  });

  const duration = project?.duration ?? 0;
  const fps = project?.file?.fps ?? 30;
  const span = visibleSpan(duration);
  const fit = fitZoom(viewWidth - NAMES - 8, span);
  const zoom =
    editor.zoom === undefined ? fit : clampZoom(editor.zoom, fit, fps);

  /** Zooms keeping time `t` at `x` pixels from the lane's left edge, as seen on screen. */
  const zoomTo = (next: number, t: number, x: number) => {
    const z = clampZoom(next, fit, fps);
    pendingScroll.current = scrollKeeping(t, x, z);
    editorState.setZoom(z);
  };
  const laneX = (clientX: number) =>
    clientX - (scrollerRef.current?.getBoundingClientRect().left ?? 0) - NAMES;
  const timeAt = (clientX: number) =>
    Math.max(
      0,
      (laneX(clientX) + (scrollerRef.current?.scrollLeft ?? 0)) / zoom,
    );

  if (error) return <div className="p-4 text-destructive text-sm">{error}</div>;
  if (!state) return <ListSkeleton rows={4} />;
  if (!project)
    return (
      <p className="p-4 text-muted-foreground text-sm">
        {state.root
          ? "Create or select a project."
          : "Open a workspace to see its projects."}
      </p>
    );

  const { timeline } = project;
  const px = (t: number) => t * zoom;
  const laneWidth = Math.max(px(span), viewWidth - NAMES);
  const markers = Object.entries(project.markers).sort((a, b) => a[1] - b[1]);
  const step = tickStep(zoom);
  const ticks = Array.from(
    { length: Math.floor(laneWidth / zoom / step) + 1 },
    (_, i) => i * step,
  );
  const minor = step / (step >= 1 ? 4 : 2);
  const minors = Array.from(
    { length: Math.floor(laneWidth / zoom / minor) + 1 },
    (_, i) => i * minor,
  );

  const candidates = (except: string) => [
    0,
    editor.time,
    ...markers.map(([, t]) => t),
    ...Object.entries(project.clips).flatMap(([id, s]) =>
      id === except || !s ? [] : [s.start, s.end],
    ),
  ];
  const result = (d: Drag) =>
    dragClip(
      d.clip,
      d.span,
      d.delta,
      d.mode,
      candidates(d.clip.id),
      8 / zoom,
      fps,
    );
  /** A marker moves like a zero-length clip: snapped, and an anchored one keeps its anchor. */
  const markerResult = (d: MarkerDrag) =>
    dragClip(
      { id: d.marker.id, module: "", start: d.marker.at, duration: 1 },
      { start: d.t0, end: d.t0 },
      d.delta,
      "move",
      candidates("").filter((t) => t !== d.t0),
      8 / zoom,
      fps,
    );

  const ownMarkers = new Map((timeline?.markers ?? []).map((m) => [m.id, m]));
  const cueOf = new Map<string, Record<string, unknown> | undefined>([
    ...project.scriptMarkers.map((m) => [m.id, m.cue] as const),
    ...(timeline?.markers ?? []).map((m) => [m.id, m.cue] as const),
  ]);
  const scriptMarker = new Map(project.scriptMarkers.map((m) => [m.id, m]));

  const startDrag = (e: React.PointerEvent, clip: Clip, mode: DragMode) => {
    const placed = project.clips[clip.id];
    if (!placed) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    editorState.select(clip.id);
    setDrag({
      clip,
      span: placed,
      mode,
      x0: e.clientX,
      delta: 0,
      pointer: e.pointerId,
    });
  };
  const moveDrag = (e: React.PointerEvent) => {
    if (drag && e.pointerId === drag.pointer)
      setDrag({ ...drag, delta: (e.clientX - drag.x0) / zoom });
  };
  const endDrag = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const { changes } = result(drag);
    setDrag(undefined);
    if (changes)
      void run("timeline.updateClip", {
        project: project.name,
        clipId: drag.clip.id,
        changes,
      });
  };

  const tracks = [...(timeline?.tracks ?? [])].reverse();
  const playhead = px(editor.time);

  return (
    <div
      ref={scrollerRef}
      className="relative h-full select-none overflow-auto text-sm"
      onScroll={(e) => setScrollLeft(e.currentTarget.scrollLeft)}
      onWheel={(e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        zoomTo(
          zoom * Math.exp(-e.deltaY / 200),
          timeAt(e.clientX),
          laneX(e.clientX),
        );
      }}
    >
      <div
        className="relative"
        style={{ width: NAMES + laneWidth, minHeight: "100%" }}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) editorState.select(undefined);
        }}
      >
        {/* The pinned head: timecode in the corner, the ruler, then the markers. */}
        <div className="sticky top-0 z-20 flex border-b bg-card">
          <div
            className="sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r bg-card px-3"
            style={{ width: NAMES }}
          >
            <span
              className="font-mono text-base tabular-nums"
              title="Playhead (minutes:seconds:frames)"
            >
              {timecode(editor.time, fps)}
            </span>
            <span className="text-[10px] text-muted-foreground">
              {timecode(duration, fps)} · {fps} fps
            </span>
          </div>
          <div className="relative" style={{ width: laneWidth }}>
            <div
              role="slider"
              aria-label="Playhead. Drag sideways to scrub, up or down to zoom."
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={editor.time}
              tabIndex={0}
              title="Click to move the playhead. Drag sideways to scrub, down to zoom in, up to zoom out. Double-click to fit."
              className={cn(
                "relative h-7 border-b bg-muted/40",
                ruler?.mode === "zoom"
                  ? "cursor-ns-resize"
                  : "cursor-col-resize",
              )}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") editorState.step(-1);
                if (e.key === "ArrowRight") editorState.step(1);
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                const t = timeAt(e.clientX);
                editorState.seek(t);
                setRuler({
                  pointer: e.pointerId,
                  x0: e.clientX,
                  y0: e.clientY,
                  zoom0: zoom,
                  t0: t,
                });
              }}
              onPointerMove={(e) => {
                if (!ruler || e.pointerId !== ruler.pointer) return;
                const dx = e.clientX - ruler.x0;
                const dy = e.clientY - ruler.y0;
                const mode =
                  ruler.mode ??
                  (Math.hypot(dx, dy) < 4
                    ? undefined
                    : Math.abs(dy) > Math.abs(dx)
                      ? "zoom"
                      : "scrub");
                if (mode !== ruler.mode) setRuler({ ...ruler, mode });
                if (mode === "scrub") editorState.seek(timeAt(e.clientX));
                if (mode === "zoom")
                  zoomTo(
                    zoomFromDrag(ruler.zoom0, dy),
                    ruler.t0,
                    laneX(e.clientX),
                  );
              }}
              onPointerUp={() => setRuler(undefined)}
              onDoubleClick={() => editorState.setZoom(undefined)}
            >
              {minors.map((t) => (
                <span
                  key={`m${t}`}
                  className="absolute bottom-0 h-1 border-muted-foreground/30 border-l"
                  style={{ left: px(t) }}
                />
              ))}
              {ticks.map((t) => (
                <span
                  key={t}
                  className="absolute bottom-0 h-2.5 border-muted-foreground/60 border-l"
                  style={{ left: px(t) }}
                >
                  <span className="absolute bottom-2 left-1 whitespace-nowrap text-[10px] text-muted-foreground">
                    {tickLabel(t)}
                  </span>
                </span>
              ))}
              <span
                className="pointer-events-none absolute bottom-0 size-0 border-x-[6px] border-x-transparent border-t-[8px] border-t-destructive"
                style={{ left: playhead - 6 }}
              />
            </div>
            <div className="relative h-6">
              {markers.map(([id, resolved], index) => {
                const own = ownMarkers.get(id);
                const spoken = scriptMarker.get(id);
                const dragging = markerDrag?.marker.id === id;
                const t =
                  dragging && markerDrag
                    ? markerResult(markerDrag).span.start
                    : resolved;
                const next = markers[index + 1]?.[1];
                const room =
                  next === undefined || dragging
                    ? undefined
                    : Math.max(18, px(next - t) - 2);
                const cue = cueText(cueOf.get(id));
                const title = spoken
                  ? `Narration marker "${id}": the word “${spoken.word}” is spoken at ${secs(resolved)}${cue ? `, cue ${cue}` : ""}. It moves with the voice-over; to change it, edit script.md. Click to go there.`
                  : `Timeline marker "${id}" at ${secs(resolved)}${own && typeof own.at !== "number" ? ` (${timeText(own.at)})` : ""}${cue ? `, cue ${cue}` : ""}${own?.note ? `: ${own.note}` : ""}. Drag to move it; click to go there.`;
                return (
                  <span
                    key={id}
                    title={title}
                    className={cn(
                      "absolute top-0.5 flex h-5 items-center gap-1 overflow-hidden whitespace-nowrap rounded-r border-l-2 px-1 text-[10px]",
                      spoken
                        ? "cursor-pointer border-highlight bg-highlight/15 text-highlight"
                        : "cursor-grab border-info bg-info/15 text-info",
                      dragging && "z-10 cursor-grabbing",
                    )}
                    style={{ left: px(t), maxWidth: room }}
                    onPointerDown={(e) => {
                      if (!own) return;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      setMarkerDrag({
                        marker: own,
                        t0: resolved,
                        x0: e.clientX,
                        delta: 0,
                        pointer: e.pointerId,
                      });
                    }}
                    onPointerMove={(e) => {
                      if (
                        markerDrag?.marker.id !== id ||
                        e.pointerId !== markerDrag.pointer
                      )
                        return;
                      setMarkerDrag({
                        ...markerDrag,
                        delta: (e.clientX - markerDrag.x0) / zoom,
                      });
                    }}
                    onPointerUp={(e) => {
                      if (
                        markerDrag?.marker.id === id &&
                        e.pointerId === markerDrag.pointer
                      ) {
                        const { changes } = markerResult(markerDrag);
                        setMarkerDrag(undefined);
                        if (changes?.start !== undefined) {
                          void run("timeline.setMarker", {
                            project: project.name,
                            marker: { ...markerDrag.marker, at: changes.start },
                          });
                          return;
                        }
                      }
                      editorState.seek(resolved);
                    }}
                  >
                    {spoken ? (
                      <Mic className="size-3 shrink-0" />
                    ) : (
                      <Flag className="size-3 shrink-0" />
                    )}
                    <span className="truncate">
                      {id}
                      {cue && <span className="opacity-70"> · {cue}</span>}
                    </span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {tracks.map((track, index) => (
          <div key={track.id} className="flex h-10 border-b">
            <div
              className="sticky left-0 z-[16] flex shrink-0 items-center border-r bg-card px-3 text-muted-foreground text-xs"
              style={{ width: NAMES }}
              title={
                index === 0 ? "The top track is drawn in front." : undefined
              }
            >
              <span className="truncate">{track.name ?? track.id}</span>
            </div>
            <div
              className="relative my-1"
              style={{ width: laneWidth }}
              onPointerDown={(e) => {
                editorState.select(undefined);
                editorState.seek(timeAt(e.clientX));
              }}
            >
              {track.clips.map((clip) => {
                const placed = project.clips[clip.id];
                if (!placed) return null;
                const live =
                  drag?.clip.id === clip.id ? result(drag).span : placed;
                const selected = editor.selected === clip.id;
                const anchored = typeof clip.start !== "number";
                const kind = modules.lookup(clip.module)?.kind;
                const look = clipLook(kind, selected);
                return (
                  // biome-ignore lint/a11y/useSemanticElements: a clip is dragged, and holds its own resize handle
                  <div
                    key={clip.id}
                    role="button"
                    tabIndex={0}
                    className={cn(
                      "absolute top-0 bottom-0 cursor-grab overflow-hidden whitespace-nowrap rounded border px-1.5 text-[11px] leading-8",
                      look.className,
                      drag?.clip.id === clip.id && "cursor-grabbing opacity-90",
                    )}
                    style={{
                      ...look.style,
                      left: px(live.start),
                      width: Math.max(4, px(live.end - live.start)),
                    }}
                    title={`${clip.id} (${clip.module}${kind === "effect" ? ": an adjustment, filters every track below" : kind === undefined ? ": no such module" : ""}${clip.transition ? `, arrives with a ${clip.transition.duration}s ${clip.transition.module}` : ""}) ${secs(live.start)} → ${secs(live.end)}${anchored ? `, starts at ${timeText(clip.start)} (⚓ moves with it)` : ""}. Drag to move, drag the right edge to change its length.`}
                    onPointerDown={(e) => startDrag(e, clip, "move")}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onKeyDown={(e) =>
                      e.key === "Enter" && editorState.select(clip.id)
                    }
                  >
                    {clip.transition && (
                      // The incoming clip's ramp over the outgoing one.
                      <span
                        className="absolute top-0 bottom-0 left-0 border-highlight/60 border-r"
                        style={{
                          width: px(clip.transition.duration),
                          backgroundImage:
                            "linear-gradient(to top right, color-mix(in oklab, var(--highlight) 45%, transparent) 50%, transparent 50%)",
                        }}
                      />
                    )}
                    {/* The name stays in view while the clip's start is scrolled off to the left. */}
                    <span
                      className="relative"
                      style={{
                        marginLeft: Math.max(
                          0,
                          Math.min(
                            scrollLeft - px(live.start),
                            px(live.end - live.start) - 60,
                          ),
                        ),
                      }}
                    >
                      {anchored ? "⚓ " : ""}
                      {clip.id}
                    </span>
                    <span
                      className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize bg-info/40"
                      onPointerDown={(e) => startDrag(e, clip, "resize")}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {/* Marker lines and the playhead over the tracks; the pinned head covers them as they scroll. */}
        <div
          className="pointer-events-none absolute top-0 bottom-0 z-[15]"
          style={{ left: NAMES, width: laneWidth }}
        >
          {markers.map(([id, t]) => (
            <div
              key={id}
              className="absolute top-0 bottom-0 border-highlight/40 border-l border-dashed"
              style={{ left: px(t) }}
            />
          ))}
          <div
            className="absolute top-0 bottom-0 border-destructive border-l-2"
            style={{ left: playhead - 1 }}
          />
        </div>
      </div>
    </div>
  );
};
