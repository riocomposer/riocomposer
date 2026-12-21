import type { WidgetProps } from "@riocomposer/sdk";
import type { Clip, ClipSpan, Marker, Time } from "@riocomposer/timeline";
import { cn, ListSkeleton } from "@riocomposer/ui";
import {
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Eye,
  EyeOff,
  Flag,
  Mic,
  SkipForward,
} from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { defaults } from "../../common/settings";
import {
  clearLegacyWidth,
  editorState,
  legacyNamesWidth,
  useEditorState,
} from "./editorState";
import { Diamond, KeyframeRow } from "./KeyframeRow";
import { clipKeyTimes, removeKeyframe, trackRows } from "./keyframeRows";
import { type DropPoint, placeDrag, usePlaceDrag } from "./placeDrag";
import { useProjectModules } from "./rendererModules";
import { evaluateAt, resolveProject } from "./resolveProject";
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

/** A clip's colours by what its module does: an adjustment (an effect as a clip) is striped, a composition is its own colour. */
const clipLook = (
  kind: string | undefined,
  selected: boolean,
  composition = false,
) => {
  if (composition)
    return {
      className: selected
        ? "border-highlight bg-highlight/35"
        : "border-highlight/50 bg-highlight/15 hover:bg-highlight/25",
    };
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

/** A drag let go of is `released`: it is still drawn until its edit is on screen. */
type Drag = {
  released?: boolean;
  clip: Clip;
  span: ClipSpan;
  mode: DragMode;
  x0: number;
  delta: number;
  pointer: number;
};
type MarkerDrag = {
  released?: boolean;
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
  const NAMES = editor.namesWidth;
  const root = state?.root;
  const saved = state?.namesWidth;
  const initial = state?.defaultNamesWidth ?? defaults.timelineNamesWidth;
  const persistWidth = (width?: number) => {
    if (root)
      void ctx.host
        .call("saveNamesWidth", root, width)
        .catch((e) => ctx.notify(String(e), "error"));
  };
  useLayoutEffect(() => {
    if (!root) return;
    const legacy = saved === undefined ? legacyNamesWidth() : undefined;
    editorState.setNamesWidth(saved ?? legacy ?? initial);
    if (legacy !== undefined)
      void ctx.host
        .call("saveNamesWidth", root, legacy)
        .then(clearLegacyWidth)
        .catch((e) => ctx.notify(String(e), "error"));
  }, [root, saved, initial, ctx]);
  const [resizing, setResizing] = useState<{
    pointer: number;
    x0: number;
    w0: number;
  }>();
  const [viewWidth, setViewWidth] = useState(0);
  const [drag, setDrag] = useState<Drag>();
  const [markerDrag, setMarkerDrag] = useState<MarkerDrag>();
  const [ruler, setRuler] = useState<RulerDrag>();
  /** A scroll to apply once the new zoom has laid out. */
  const pendingScroll = useRef<number | undefined>(undefined);
  const hasProject = Boolean(project);
  const dragging = usePlaceDrag();
  /** Where a screen point lands on the timeline, for a composition dropped on it; set each render. */
  const dropRef =
    useRef<(x: number, y: number) => DropPoint | undefined>(undefined);
  useEffect(() => {
    const target = (x: number, y: number) => dropRef.current?.(x, y);
    placeDrag.setTarget(target);
    return () => placeDrag.setTarget(undefined);
  }, []);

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
  dropRef.current = (x, y) => {
    const box = scrollerRef.current?.getBoundingClientRect();
    if (
      !box ||
      x < box.left + NAMES ||
      x > box.right ||
      y < box.top ||
      y > box.bottom
    )
      return undefined;
    const row = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-track-id]");
    return {
      trackId: row?.dataset.trackId,
      time: Math.round(timeAt(x) * fps) / fps,
    };
  };
  const hover = dragging ? dropRef.current(dragging.x, dragging.y) : undefined;
  const compositionOf = new Map(
    project.compositions.filter((c) => !c.main).map((c) => [c.id, c]),
  );
  const inComposition = project.composition !== "main";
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
    if (drag && !drag.released && e.pointerId === drag.pointer)
      setDrag({ ...drag, delta: (e.clientX - drag.x0) / zoom });
  };
  const endDrag = (e: React.PointerEvent) => {
    if (!drag || drag.released || e.pointerId !== drag.pointer) return;
    const { changes } = result(drag);
    if (!changes) return setDrag(undefined);
    const released = { ...drag, released: true };
    setDrag(released);
    void run("timeline.updateClip", {
      project: project.name,
      clipId: drag.clip.id,
      changes,
    }).then(() => setDrag((d) => (d === released ? undefined : d)));
  };

  /** The names column's right edge: drag it to make the column wider or narrower. */
  const resizer = (
    // biome-ignore lint/a11y/noStaticElementInteractions: a pointer-only drag handle
    <span
      title="Drag to resize the names column"
      className={cn(
        "absolute top-0 -right-1 bottom-0 z-10 w-2 cursor-col-resize hover:bg-info/30",
        resizing && "bg-info/40",
      )}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setResizing({ pointer: e.pointerId, x0: e.clientX, w0: NAMES });
      }}
      onPointerMove={(e) => {
        if (resizing && e.pointerId === resizing.pointer)
          editorState.setNamesWidth(resizing.w0 + e.clientX - resizing.x0);
      }}
      onPointerUp={() => {
        setResizing(undefined);
        persistWidth(editorState.get().namesWidth);
      }}
      onDoubleClick={() => {
        editorState.setNamesWidth(initial);
        persistWidth();
      }}
    />
  );
  const tracks = [...(timeline?.tracks ?? [])].reverse();
  const playhead = px(editor.time);
  const resolved = resolveProject(project);
  const resolve = (t: Time) => resolved?.time(t);
  const setParam = (clipId: string, name: string, value: unknown) =>
    run("timeline.setParam", {
      project: project.name,
      clipId,
      name,
      value,
    });
  const valueAt = (clip: Clip, param: string) => {
    const def = modules.lookup(clip.module);
    const span = project.clips[clip.id];
    const raw = clip.params?.[param];
    if (!def || !span) return raw;
    return evaluateAt(project, clip, def, span, editor.time)[param] ?? raw;
  };
  const keyCandidates = [
    editor.time,
    ...markers.map(([, t]) => t),
    ...Object.values(project.clips).flatMap((s) => (s ? [s.start, s.end] : [])),
  ];
  const removeSelectedKey = () => {
    const key = editor.selectedKey;
    if (!key) return;
    const clip = timeline?.tracks
      .flatMap((t) => t.clips)
      .find((c) => c.id === key.clipId);
    if (!clip) return;
    setParam(clip.id, key.param, removeKeyframe(clip, key.param, key.index));
    editorState.selectKey(undefined);
  };

  const breadcrumb = inComposition && (
    <nav
      aria-label="Composition"
      className="flex h-7 shrink-0 items-center gap-1 border-b bg-card px-2 text-xs"
    >
      <button
        type="button"
        className="rounded px-1 text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() =>
          void run("rio.openComposition", {
            project: project.name,
            composition: "main",
          })
        }
      >
        main
      </button>
      <ChevronRight className="size-3 text-muted-foreground" />
      <span className="flex items-center gap-1 font-medium">
        <Clapperboard className="size-3 text-highlight" />
        {project.composition}
      </span>
      <span className="ml-2 text-muted-foreground">
        A composition: double-click a marker to make it a beat.
      </span>
    </nav>
  );

  return (
    <div className="flex h-full flex-col">
      {breadcrumb}
      <div
        ref={scrollerRef}
        role="application"
        aria-label="Timeline. Delete removes the selected keyframe."
        // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so Delete removes the selected keyframe
        tabIndex={0}
        className="relative min-h-0 flex-1 select-none overflow-auto text-sm outline-none"
        onKeyDown={(e) => {
          if (
            (e.key === "Delete" || e.key === "Backspace") &&
            editor.selectedKey &&
            !(e.target as HTMLElement).closest(
              "input, textarea, select, [contenteditable]",
            )
          ) {
            e.preventDefault();
            removeSelectedKey();
          }
        }}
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
          className="relative flex flex-col"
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
              {resizer}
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
                  const beat = own?.beat === true;
                  const title = spoken
                    ? `Narration marker "${id}": the word “${spoken.word}” is spoken at ${secs(resolved)}${cue ? `, cue ${cue}` : ""}. It moves with the voice-over; to change it, edit script.md. Click to go there.`
                    : `${beat ? "Beat" : "Timeline marker"} "${id}" at ${secs(resolved)}${own && typeof own.at !== "number" ? ` (${timeText(own.at)})` : ""}${cue ? `, cue ${cue}` : ""}${own?.note ? `: ${own.note}` : ""}.${beat ? " The composition holds here until the clip placing it says when to go on." : ""} Drag to move it; click to go there.${inComposition ? ` Double-click to make it ${beat ? "a plain marker" : "a beat"}.` : ""}`;
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: a marker is dragged along its row; a button would take its own focus and padding
                    <span
                      key={id}
                      title={title}
                      className={cn(
                        "absolute top-0.5 flex h-5 items-center gap-1 overflow-hidden whitespace-nowrap rounded-r border-l-2 px-1 text-[10px]",
                        spoken
                          ? "cursor-pointer border-highlight bg-highlight/15 text-highlight"
                          : beat
                            ? "cursor-grab border-success bg-success/15 text-success"
                            : "cursor-grab border-info bg-info/15 text-info",
                        dragging && "z-10 cursor-grabbing",
                      )}
                      style={{ left: px(t), maxWidth: room }}
                      role="button"
                      tabIndex={-1}
                      aria-label={`${spoken ? "Narration marker" : beat ? "Beat" : "Marker"} ${id}`}
                      onDoubleClick={() => {
                        if (!own || !inComposition) return;
                        void run("timeline.setMarker", {
                          project: project.name,
                          marker: { ...own, beat: beat ? undefined : true },
                        });
                      }}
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
                          markerDrag.released ||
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
                          !markerDrag.released &&
                          e.pointerId === markerDrag.pointer
                        ) {
                          const { changes } = markerResult(markerDrag);
                          if (changes?.start === undefined)
                            setMarkerDrag(undefined);
                          else {
                            const released = { ...markerDrag, released: true };
                            setMarkerDrag(released);
                            void run("timeline.setMarker", {
                              project: project.name,
                              marker: {
                                ...markerDrag.marker,
                                at: changes.start,
                              },
                            }).then(() =>
                              setMarkerDrag((d) =>
                                d === released ? undefined : d,
                              ),
                            );
                            return;
                          }
                        }
                        editorState.seek(resolved);
                      }}
                    >
                      {spoken ? (
                        <Mic className="size-3 shrink-0" />
                      ) : beat ? (
                        <SkipForward className="size-3 shrink-0" />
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

          {tracks.map((track, index) => {
            const rows = trackRows(track, project.clips, resolve);
            const open =
              rows.length > 0 && editor.openTracks.includes(track.id);
            return (
              <div key={track.id}>
                {/* Each cell draws its own divider: the names cell sits over the playhead, so no line shows through it. */}
                {/* biome-ignore lint/a11y/useSemanticElements: a fieldset would bring a border and padding to a timeline row; the group only names the track */}
                <div
                  className={cn(
                    "flex h-10",
                    hover?.trackId === track.id && "bg-highlight/10",
                  )}
                  role="group"
                  aria-label={`Track ${track.name ?? track.id}`}
                  data-track-id={track.id}
                >
                  <div
                    className={cn(
                      "sticky left-0 z-[16] flex shrink-0 items-center gap-1 border-r border-b bg-card pr-2 pl-1 text-muted-foreground text-xs",
                      open && "border-b-border/40",
                    )}
                    style={{ width: NAMES }}
                    title={
                      index === 0
                        ? "The top track is drawn in front."
                        : undefined
                    }
                  >
                    {rows.length > 0 ? (
                      <button
                        type="button"
                        className="rounded p-px hover:bg-accent hover:text-foreground"
                        title={
                          open ? "Hide the keyframes" : "Show the keyframes"
                        }
                        aria-label={`${open ? "Hide" : "Show"} the keyframes of ${track.name ?? track.id}`}
                        aria-expanded={open}
                        onClick={() => editorState.showKeyframes([track.id])}
                      >
                        {open ? (
                          <ChevronDown className="size-3.5" />
                        ) : (
                          <ChevronRight className="size-3.5" />
                        )}
                      </button>
                    ) : (
                      <span className="w-4 shrink-0" />
                    )}
                    <span
                      className={cn(
                        "flex-1 truncate",
                        track.hidden && "opacity-50",
                      )}
                      title={track.name ?? track.id}
                    >
                      {track.name ?? track.id}
                    </span>
                    <button
                      type="button"
                      className={cn(
                        "shrink-0 rounded p-0.5 hover:bg-accent hover:text-foreground",
                        track.hidden && "text-warning",
                      )}
                      title={
                        track.hidden
                          ? "Hidden: not drawn in the viewport or in renders. Click to show."
                          : "Hide this track"
                      }
                      aria-label={`${track.hidden ? "Show" : "Hide"} track ${track.name ?? track.id}`}
                      aria-pressed={track.hidden ?? false}
                      onClick={() =>
                        void run("timeline.updateTrack", {
                          project: project.name,
                          trackId: track.id,
                          hidden: !track.hidden,
                        })
                      }
                    >
                      {track.hidden ? (
                        <EyeOff className="size-3.5" />
                      ) : (
                        <Eye className="size-3.5" />
                      )}
                    </button>
                    {resizer}
                  </div>
                  <div
                    className={cn(
                      "shrink-0 border-b py-1",
                      open && "border-b-border/40",
                    )}
                    style={{ width: laneWidth }}
                  >
                    <div
                      className={cn(
                        "relative h-full",
                        track.hidden && "opacity-40",
                      )}
                      onPointerDown={(e) => {
                        editorState.select(undefined);
                        editorState.seek(timeAt(e.clientX));
                      }}
                    >
                      {track.clips.map((clip) => {
                        const placed = project.clips[clip.id];
                        if (!placed) return null;
                        const live =
                          drag?.clip.id === clip.id
                            ? result(drag).span
                            : placed;
                        const selected = editor.selected === clip.id;
                        const anchored = typeof clip.start !== "number";
                        const kind = modules.lookup(clip.module)?.kind;
                        const placedComposition = compositionOf.get(
                          clip.module,
                        );
                        const look = clipLook(
                          kind,
                          selected,
                          placedComposition !== undefined,
                        );
                        const beatTimes = placedComposition
                          ? Object.entries(clip.beats ?? {}).flatMap(
                              ([b, t]) => {
                                const at =
                                  typeof t === "number"
                                    ? placed.start + t
                                    : resolve(t);
                                return at === undefined ? [] : [{ id: b, at }];
                              },
                            )
                          : [];
                        return (
                          // biome-ignore lint/a11y/useSemanticElements: a clip is dragged, and holds its own resize handle
                          <div
                            key={clip.id}
                            role="button"
                            tabIndex={0}
                            aria-label={clip.id}
                            aria-pressed={selected}
                            className={cn(
                              // overflow-clip, not hidden: hidden would make the clip a scroll container and stop its name from sticking.
                              "absolute top-0 bottom-0 cursor-grab overflow-clip whitespace-nowrap rounded border px-1.5 text-[11px] leading-8",
                              look.className,
                              drag?.clip.id === clip.id &&
                                "cursor-grabbing opacity-90",
                            )}
                            style={{
                              ...look.style,
                              left: px(live.start),
                              width: Math.max(4, px(live.end - live.start)),
                            }}
                            title={`${clip.id} (${clip.module}${placedComposition ? ": a composition, double-click to edit it" : kind === "effect" ? ": an adjustment, filters every track below" : kind === undefined ? ": no such module" : ""}${clip.transition ? `, arrives with a ${clip.transition.duration}s ${clip.transition.module}` : ""}) ${secs(live.start)} → ${secs(live.end)}${anchored ? `, starts at ${timeText(clip.start)} (⚓ moves with it)` : ""}${beatTimes.length ? `. Beats: ${beatTimes.map((b) => `${b.id} at ${secs(b.at)}`).join(", ")}` : ""}. Drag to move, drag the right edge to change its length.`}
                            onDoubleClick={() => {
                              if (placedComposition)
                                void run("rio.openComposition", {
                                  project: project.name,
                                  composition: placedComposition.id,
                                });
                            }}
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
                            {/*
                          The name sticks just right of the names column while the clip's start
                          is scrolled off. The browser does it as it scrolls, so it never lags.
                        */}
                            <span
                              className="sticky inline-block"
                              style={{ left: NAMES + 6 }}
                            >
                              {anchored ? "⚓ " : ""}
                              {placedComposition && (
                                <Clapperboard className="mr-1 inline size-3 align-[-2px]" />
                              )}
                              {clip.id}
                            </span>
                            {beatTimes.map((b) => (
                              <span
                                key={b.id}
                                title={`Beat "${b.id}" at ${secs(b.at)}`}
                                className="pointer-events-none absolute top-0 bottom-0 border-success border-l-2"
                                style={{ left: px(b.at - live.start) }}
                              >
                                <SkipForward className="absolute top-0.5 left-0.5 size-2.5 text-success" />
                              </span>
                            ))}
                            {!open &&
                              clipKeyTimes(clip, placed, resolve).map((t) => (
                                <Diamond
                                  key={t}
                                  size={5}
                                  className="pointer-events-none top-auto bottom-0.5 bg-foreground/60"
                                  style={{
                                    left: px(t - placed.start),
                                    marginTop: 0,
                                  }}
                                />
                              ))}
                            <span
                              title={`Drag to change the length of ${clip.id}`}
                              className="absolute top-0 right-0 bottom-0 w-1.5 cursor-ew-resize bg-info/40"
                              onPointerDown={(e) =>
                                startDrag(e, clip, "resize")
                              }
                              onPointerMove={moveDrag}
                              onPointerUp={endDrag}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
                {open &&
                  rows.map((row, i) => (
                    <KeyframeRow
                      key={row.param}
                      row={row}
                      track={track}
                      spans={project.clips}
                      resolve={resolve}
                      px={px}
                      zoom={zoom}
                      fps={fps}
                      time={editor.time}
                      selectedKey={editor.selectedKey}
                      nameWidth={NAMES}
                      resizer={resizer}
                      laneWidth={laneWidth}
                      last={i === rows.length - 1}
                      candidates={keyCandidates}
                      valueAt={valueAt}
                      setParam={setParam}
                      focusTimeline={() => scrollerRef.current?.focus()}
                    />
                  ))}
              </div>
            );
          })}

          {/* The names column runs on below the last track, so the playhead never shows under it. */}
          <div className="flex flex-1">
            <div
              className="sticky left-0 z-[16] shrink-0 border-r bg-card"
              style={{ width: NAMES }}
            />
          </div>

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
            {hover && dragging && (
              <div
                className="absolute top-0 bottom-0 border-highlight border-l-2 bg-highlight/10"
                style={{
                  left: px(hover.time),
                  width: px(dragging.duration),
                }}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
