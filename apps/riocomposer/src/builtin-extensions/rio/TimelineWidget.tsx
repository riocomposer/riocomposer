import type { WidgetProps } from "@riocomposer/sdk";
import type { Clip, ClipSpan, Marker, Time } from "@riocomposer/timeline";
import { Button, cn, ListSkeleton } from "@riocomposer/ui";
import { Flag, Mic, Redo2, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { editorState, useEditorState } from "./editorState";
import { Problems } from "./Problems";
import { type DragMode, dragClip } from "./timelineDrag";
import { useRio } from "./useRio";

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

const tickStep = (visible: number) =>
  [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => visible / s <= 12) ??
  120;

/** The selected project's timeline: seek on the ruler, drag clips to move them, drag their right edge to change their length. */
export const TimelineWidget = ({ ctx }: WidgetProps) => {
  const { state, project, error, run } = useRio(ctx);
  const editor = useEditorState();
  const laneRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | undefined>();
  const [scrubbing, setScrubbing] = useState(false);
  const [markerDrag, setMarkerDrag] = useState<
    | { marker: Marker; t0: number; x0: number; delta: number; pointer: number }
    | undefined
  >();

  if (error) return <div className="p-4 text-destructive text-sm">{error}</div>;
  if (!state) return <ListSkeleton rows={4} />;
  if (!project) {
    return (
      <p className="p-4 text-muted-foreground text-sm">
        {state.root
          ? "Create or select a project."
          : "Open a workspace to see its projects."}
      </p>
    );
  }
  const { timeline, file } = project;
  const fps = file?.fps ?? 30;
  const visible = Math.max(project.duration * 1.15, project.duration + 1, 2);
  const pct = (t: number) => `${(t / visible) * 100}%`;
  const width = () => laneRef.current?.getBoundingClientRect().width ?? 1;
  const timeAt = (clientX: number) => {
    const rect = laneRef.current?.getBoundingClientRect();
    return rect ? ((clientX - rect.left) / rect.width) * visible : 0;
  };
  const markers = Object.entries(project.markers).sort((a, b) => a[1] - b[1]);
  const step = tickStep(visible);
  const ticks = Array.from(
    { length: Math.floor(visible / step) + 1 },
    (_, i) => i * step,
  );

  const candidates = (except: string) => [
    0,
    editor.time,
    ...markers.map(([, t]) => t),
    ...Object.entries(project.clips).flatMap(([id, span]) =>
      id === except || !span ? [] : [span.start, span.end],
    ),
  ];

  const result = (d: Drag) =>
    dragClip(
      d.clip,
      d.span,
      d.delta,
      d.mode,
      candidates(d.clip.id),
      (8 / width()) * visible,
      fps,
    );

  /** A marker moves like a zero-length clip: snapped, and an anchored one keeps its anchor. */
  const markerResult = (d: NonNullable<typeof markerDrag>) =>
    dragClip(
      { id: d.marker.id, module: "", start: d.marker.at, duration: 1 },
      { start: d.t0, end: d.t0 },
      d.delta,
      "move",
      candidates("").filter((t) => t !== d.t0),
      (8 / width()) * visible,
      fps,
    );

  const ownMarkers = new Map((timeline?.markers ?? []).map((m) => [m.id, m]));
  const cueOf = new Map<string, Record<string, unknown> | undefined>([
    ...project.scriptMarkers.map((m) => [m.id, m.cue] as const),
    ...(timeline?.markers ?? []).map((m) => [m.id, m.cue] as const),
  ]);
  const scriptMarker = new Map(project.scriptMarkers.map((m) => [m.id, m]));

  const addMarker = () => {
    let n = ownMarkers.size + 1;
    while (project.markers[`m${n}`] !== undefined) n++;
    void run("timeline.setMarker", {
      project: project.name,
      marker: { id: `m${n}`, at: editor.time },
    });
  };

  const startDrag = (e: React.PointerEvent, clip: Clip, mode: DragMode) => {
    const span = project.clips[clip.id];
    if (!span) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    editorState.select(clip.id);
    setDrag({
      clip,
      span,
      mode,
      x0: e.clientX,
      delta: 0,
      pointer: e.pointerId,
    });
  };

  const moveDrag = (e: React.PointerEvent) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    setDrag({ ...drag, delta: ((e.clientX - drag.x0) / width()) * visible });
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

  return (
    <div className="flex h-full flex-col overflow-y-auto text-sm">
      <header className="flex items-center justify-between gap-2 px-3 pt-3">
        <div>
          <h2 className="font-medium">{file?.name ?? project.name}</h2>
          {file && (
            <p className="text-muted-foreground text-xs">
              {file.width}×{file.height} · {file.fps} fps ·{" "}
              {secs(project.duration)}
            </p>
          )}
        </div>
        <div className="flex gap-1">
          <Button
            size="icon"
            title="Add a marker at the playhead"
            onClick={addMarker}
          >
            <Flag />
          </Button>
          <Button
            size="icon"
            title="Undo"
            disabled={!project.canUndo}
            onClick={() => run("timeline.undo", { project: project.name })}
          >
            <Undo2 />
          </Button>
          <Button
            size="icon"
            title="Redo"
            disabled={!project.canRedo}
            onClick={() => run("timeline.redo", { project: project.name })}
          >
            <Redo2 />
          </Button>
        </div>
      </header>

      {timeline && (
        <section className="relative mt-2 select-none px-3">
          <div className="flex">
            <div className="w-28 shrink-0 text-muted-foreground text-xs leading-6">
              markers
            </div>
            <div className="relative h-6 flex-1">
              {markers.map(([id, resolved]) => {
                const own = ownMarkers.get(id);
                const spoken = scriptMarker.get(id);
                const dragging = markerDrag?.marker.id === id;
                const t =
                  dragging && markerDrag
                    ? markerResult(markerDrag).span.start
                    : resolved;
                const title = spoken
                  ? `Narration marker "${id}": the word “${spoken.word}” is spoken at ${secs(resolved)}. It moves with the voice-over; to change it, edit script.md. Click to go there.`
                  : `Timeline marker "${id}" at ${secs(resolved)}${own && typeof own.at !== "number" ? ` (${timeText(own.at)})` : ""}${own?.note ? `: ${own.note}` : ""}. Drag to move it; click to go there.`;
                return (
                  <span
                    key={id}
                    title={title}
                    className={cn(
                      "absolute top-0.5 flex h-5 items-center gap-1 whitespace-nowrap rounded border px-1 text-[10px]",
                      spoken
                        ? "cursor-pointer border-highlight/40 bg-highlight/15 text-highlight"
                        : "cursor-grab border-info/40 bg-info/15 text-info",
                      dragging && "cursor-grabbing",
                    )}
                    style={{ left: pct(t) }}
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
                        delta:
                          ((e.clientX - markerDrag.x0) / width()) * visible,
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
                      <Mic className="size-3" />
                    ) : (
                      <Flag className="size-3" />
                    )}
                    {id}
                    {cueText(cueOf.get(id)) && (
                      <span className="opacity-70">
                        · {cueText(cueOf.get(id))}
                      </span>
                    )}
                  </span>
                );
              })}
            </div>
          </div>
          <div className="flex">
            <div className="w-28 shrink-0" />
            <div
              ref={laneRef}
              role="slider"
              aria-label="Playhead"
              aria-valuemin={0}
              aria-valuemax={project.duration}
              aria-valuenow={editor.time}
              tabIndex={0}
              className="relative h-7 flex-1 cursor-col-resize border-b"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setScrubbing(true);
                editorState.seek(timeAt(e.clientX));
              }}
              onPointerMove={(e) =>
                scrubbing && editorState.seek(timeAt(e.clientX))
              }
              onPointerUp={() => setScrubbing(false)}
            >
              {ticks.map((t) => (
                <span
                  key={t}
                  className="absolute bottom-0 h-2 border-l text-[10px] text-muted-foreground"
                  style={{ left: pct(t) }}
                >
                  <span className="absolute bottom-2 left-1 whitespace-nowrap">
                    {Number(t.toFixed(2))}s
                  </span>
                </span>
              ))}
            </div>
          </div>

          {[...timeline.tracks].reverse().map((track) => (
            <div key={track.id} className="flex items-center border-b py-1">
              <div className="w-28 shrink-0 truncate pr-2 text-muted-foreground text-xs">
                {track.name ?? track.id}
              </div>
              <div
                className="relative h-8 flex-1"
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
                  return (
                    // biome-ignore lint/a11y/useSemanticElements: a clip is dragged, and holds its own resize handle
                    <div
                      key={clip.id}
                      role="button"
                      tabIndex={0}
                      className={cn(
                        "absolute top-0 bottom-0 cursor-grab overflow-hidden rounded border px-1.5 text-[11px] leading-8",
                        selected
                          ? "border-info bg-info/35"
                          : "border-info/40 bg-info/15 hover:bg-info/25",
                        drag?.clip.id === clip.id &&
                          "cursor-grabbing opacity-90",
                      )}
                      style={{
                        left: pct(live.start),
                        width: pct(live.end - live.start),
                      }}
                      title={`${clip.id} (${clip.module}) ${secs(live.start)} → ${secs(live.end)}${typeof clip.start === "number" ? "" : `, start = ${timeText(clip.start)}`}`}
                      onPointerDown={(e) => startDrag(e, clip, "move")}
                      onPointerMove={moveDrag}
                      onPointerUp={endDrag}
                      onKeyDown={(e) =>
                        e.key === "Enter" && editorState.select(clip.id)
                      }
                    >
                      {typeof clip.start === "number" ? "" : "⚓ "}
                      {clip.id}
                      {clip.transition && (
                        <span
                          className="absolute top-0 bottom-0 left-0 bg-highlight/30"
                          style={{
                            width: `${(clip.transition.duration / clip.duration) * 100}%`,
                          }}
                        />
                      )}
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

          <div className="pointer-events-none absolute top-0 bottom-0 left-3 right-3 flex">
            <div className="w-28 shrink-0" />
            <div className="relative flex-1">
              {markers.map(([id, t]) => (
                <div
                  key={id}
                  className="absolute top-0 bottom-0 border-highlight/50 border-l border-dashed"
                  style={{ left: pct(t) }}
                />
              ))}
              <div
                className="absolute top-0 bottom-0 border-destructive border-l-2"
                style={{ left: pct(editor.time) }}
              />
            </div>
          </div>
          <p className="mt-1 text-muted-foreground text-xs">
            Top track is drawn in front. Drag a clip to move it, its right edge
            to change its length. ⚓ follows an anchor.
          </p>
        </section>
      )}

      {project.scriptMarkers.length > 0 && (
        <section className="px-3 pt-3">
          <h3 className="mb-1 text-muted-foreground text-xs uppercase">
            Script markers
          </h3>
          <ul className="text-xs">
            {project.scriptMarkers.map((m) => (
              <li key={m.id}>
                <span className="font-mono">{m.id}</span> on “{m.word}” —{" "}
                {m.time === undefined ? "not voiced yet" : secs(m.time)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="px-3 py-3">
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">
          Problems
        </h3>
        <Problems diagnostics={project.diagnostics} />
      </section>
    </div>
  );
};
