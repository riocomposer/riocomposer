import type { WidgetProps } from "@riocomposer/sdk";
import { Button, ButtonBar, cn, ListSkeleton } from "@riocomposer/ui";
import { Clapperboard, Film, Plus } from "lucide-react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { editorState } from "./editorState";
import { placeDrag, usePlaceDrag } from "./placeDrag";
import type { CompositionView, ProjectView } from "./protocol";
import { useRio } from "./useRio";

const secs = (n: number) => `${Number(n.toFixed(1))}s`;

const unique = (base: string, taken: (id: string) => boolean) => {
  if (!taken(base)) return base;
  let n = 2;
  while (taken(`${base}-${n}`)) n++;
  return `${base}-${n}`;
};

/**
 * Places a composition in the composition open in the editor: on the track
 * asked for if it is free there, else on a new track in front.
 */
export const placeComposition = async (
  run: (command: string, args?: unknown) => Promise<unknown>,
  view: ProjectView,
  composition: CompositionView,
  time: number,
  trackId?: string,
) => {
  if (view.composition === composition.id)
    throw new Error(`"${composition.id}" cannot be placed inside itself.`);
  const start = Number(Math.max(0, time).toFixed(3));
  const duration = Math.max(composition.duration, 1);
  const tracks = view.timeline?.tracks ?? [];
  const track = tracks.find((t) => t.id === trackId);
  const free = track?.clips.every((c) => {
    const span = view.clips[c.id];
    return !span || span.end <= start || span.start >= start + duration;
  });
  let target = free ? track?.id : undefined;
  if (!target) {
    target = unique(composition.id, (id) => tracks.some((t) => t.id === id));
    await run("timeline.addTrack", {
      project: view.name,
      composition: view.composition,
      track: { id: target },
    });
  }
  const id = unique(composition.id, (c) => c in view.clips);
  await run("timeline.insertClip", {
    project: view.name,
    composition: view.composition,
    trackId: target,
    clip: { id, module: composition.id, start, duration },
  });
  editorState.select(id);
};

type ItemProps = {
  composition: CompositionView;
  open: boolean;
  onOpen: () => void;
  onPlace?: () => void;
  onDrop?: (x: number, y: number) => void;
};

/** One composition: click to open it, drag it onto the timeline to place it. */
const Item = ({ composition: c, open, onOpen, onPlace, onDrop }: ItemProps) => {
  const press = useRef<{ x: number; y: number; pointer: number }>(undefined);
  /** Set when a drag ends, so the click that follows does not open the composition. */
  const dropped = useRef(false);
  const name = c.main ? "Main timeline" : c.id;
  return (
    <li className="group flex items-center gap-1">
      <button
        type="button"
        aria-label={c.main ? "Main timeline" : `Composition ${c.id}`}
        aria-current={open}
        title={
          c.main
            ? "The project's main timeline: what is exported. Click to edit it."
            : `${c.path}. Click to edit it; drag it onto the timeline to place it.`
        }
        className={cn(
          "flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded px-2 py-1 text-left hover:bg-muted",
          open && "bg-muted",
          !c.main && "cursor-grab",
        )}
        onPointerDown={(e) => {
          dropped.current = false;
          if (c.main || e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          press.current = { x: e.clientX, y: e.clientY, pointer: e.pointerId };
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || p.pointer !== e.pointerId) return;
          if (
            !placeDrag.get() &&
            Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5
          )
            return;
          placeDrag.set({
            composition: c.id,
            duration: Math.max(c.duration, 1),
            x: e.clientX,
            y: e.clientY,
          });
        }}
        onPointerUp={(e) => {
          const p = press.current;
          press.current = undefined;
          if (!p || p.pointer !== e.pointerId || !placeDrag.get()) return;
          placeDrag.set(undefined);
          dropped.current = true;
          onDrop?.(e.clientX, e.clientY);
        }}
        onPointerCancel={() => {
          press.current = undefined;
          placeDrag.set(undefined);
        }}
        onClick={() => {
          if (dropped.current) {
            dropped.current = false;
            return;
          }
          onOpen();
        }}
      >
        {c.main ? (
          <Film className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <Clapperboard className="size-3.5 shrink-0 text-highlight" />
        )}
        <span className="flex-1 truncate">{name}</span>
        <span
          className={cn(
            "shrink-0 text-xs",
            c.broken ? "text-destructive" : "text-muted-foreground",
          )}
        >
          {c.broken
            ? "broken"
            : `${secs(c.duration)}${c.beats.length ? ` · ${c.beats.length} beat${c.beats.length > 1 ? "s" : ""}` : ""}`}
        </span>
      </button>
      {onPlace && (
        <Button
          size="icon"
          className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
          aria-label={`Place ${c.id} at the playhead`}
          title={`Place ${c.id} at the playhead`}
          onClick={onPlace}
        >
          <Plus className="size-3.5" />
        </Button>
      )}
    </li>
  );
};

/**
 * The selected project's compositions (ADR 0033): the main timeline, then
 * every timeline built once and placed as one clip. Click one to edit it;
 * drag one onto the timeline, or press its +, to place it.
 */
export const CompositionsWidget = ({ ctx }: WidgetProps) => {
  const { state, project, error, run } = useRio(ctx);
  const dragging = usePlaceDrag();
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

  const place = (c: CompositionView, time: number, trackId?: string) =>
    placeComposition(
      (command, args) => ctx.commands.execute(command, args),
      project,
      c,
      time,
      trackId,
    ).catch((e) => ctx.notify((e as Error).message, "error"));

  const main = project.compositions.filter((c) => c.main);
  const others = project.compositions.filter((c) => !c.main);
  const open = (id: string) =>
    void run("rio.openComposition", { project: project.name, composition: id });

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 text-sm">
      <header>
        <h2 className="font-medium">{project.name}</h2>
        <p className="text-muted-foreground text-xs">
          A composition is a timeline you build once and place as one clip. Its
          beats hold it until the clip says when to go on.
        </p>
      </header>
      <ul aria-label="Compositions">
        {main.map((c) => (
          <Item
            key={c.id}
            composition={c}
            open={project.composition === c.id}
            onOpen={() => open(c.id)}
          />
        ))}
        {others.map((c) => (
          <Item
            key={c.id}
            composition={c}
            open={project.composition === c.id}
            onOpen={() => open(c.id)}
            onPlace={
              project.composition === c.id
                ? undefined
                : () => void place(c, editorState.get().time)
            }
            onDrop={(x, y) => {
              const point = placeDrag.dropAt(x, y);
              if (point) void place(c, point.time, point.trackId);
            }}
          />
        ))}
      </ul>
      {others.length === 0 && (
        <p className="text-muted-foreground text-xs">
          No compositions yet. Make one for a chart, a title or a scene, then
          place it on the main timeline.
        </p>
      )}
      <ButtonBar alignment="left">
        <Button
          onClick={() =>
            void run("rio.newComposition", { project: project.name })
          }
        >
          New Composition…
        </Button>
      </ButtonBar>
      {dragging &&
        createPortal(
          <div
            className="pointer-events-none fixed z-50 rounded border border-highlight bg-highlight/20 px-2 py-1 text-xs shadow"
            style={{ left: dragging.x + 12, top: dragging.y + 8 }}
          >
            {dragging.composition} · {secs(dragging.duration)}
          </div>,
          document.body,
        )}
    </div>
  );
};
