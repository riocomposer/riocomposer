import type { WidgetProps } from "@riocomposer/sdk";
import type { Time } from "@riocomposer/timeline";
import { Button, cn, ListSkeleton } from "@riocomposer/ui";
import { Redo2, Undo2 } from "lucide-react";
import { Problems } from "./Problems";
import { useRio } from "./useRio";

const secs = (n: number) => `${Number(n.toFixed(2))}s`;
const timeText = (t: Time) =>
  typeof t === "number"
    ? secs(t)
    : `${t.at}${t.offset ? ` ${t.offset > 0 ? "+" : ""}${t.offset}s` : ""}`;

/** The selected project's timeline, read-only for now: tracks, clips at their resolved times, markers and problems. */
export const TimelineWidget = ({ ctx }: WidgetProps) => {
  const { state, project, error, run } = useRio(ctx);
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
  const length = Math.max(project.duration, 1);
  const pct = (t: number) => `${(t / length) * 100}%`;
  const markers = Object.entries(project.markers).sort((a, b) => a[1] - b[1]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3 text-sm">
      <header className="flex items-center justify-between gap-2">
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
        <section className="relative">
          {markers.map(([id, t]) => (
            <div
              key={id}
              className="pointer-events-none absolute top-0 bottom-0 z-10 border-highlight border-l"
              style={{ left: `calc(7rem + (100% - 7rem) * ${t / length})` }}
              title={`${id} at ${secs(t)}`}
            >
              <span className="ml-1 text-[10px] text-highlight">{id}</span>
            </div>
          ))}
          <div className="h-4" />
          {[...timeline.tracks].reverse().map((track) => (
            <div key={track.id} className="flex items-center border-t py-1">
              <div className="w-28 shrink-0 truncate pr-2 text-muted-foreground text-xs">
                {track.name ?? track.id}
              </div>
              <div className="relative h-7 flex-1">
                {track.clips.map((clip) => {
                  const span = project.clips[clip.id];
                  if (!span) return null;
                  return (
                    <div
                      key={clip.id}
                      className="absolute top-0 bottom-0 overflow-hidden rounded border border-info/40 bg-info/15 px-1 text-[11px] leading-7"
                      style={{
                        left: pct(span.start),
                        width: pct(span.end - span.start),
                      }}
                      title={`${clip.id} (${clip.module}) ${secs(span.start)} → ${secs(span.end)}${typeof clip.start === "number" ? "" : `, start = ${timeText(clip.start)}`}`}
                    >
                      {clip.id}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <p className="mt-1 text-muted-foreground text-xs">
            Top track is drawn in front.
          </p>
        </section>
      )}

      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">Clips</h3>
        <table className="selectable w-full text-xs">
          <tbody>
            {timeline?.tracks.flatMap((track) =>
              track.clips.map((clip) => {
                const span = project.clips[clip.id];
                return (
                  <tr key={clip.id} className="border-t">
                    <td className="py-1 font-mono">{clip.id}</td>
                    <td className="text-muted-foreground">{clip.module}</td>
                    <td className={cn(!span && "text-destructive")}>
                      {span
                        ? `${secs(span.start)} → ${secs(span.end)}`
                        : "unplaced"}
                    </td>
                    <td className="text-muted-foreground">
                      {typeof clip.start === "number"
                        ? ""
                        : timeText(clip.start)}
                    </td>
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </section>

      {project.scriptMarkers.length > 0 && (
        <section>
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

      <section>
        <h3 className="mb-1 text-muted-foreground text-xs uppercase">
          Problems
        </h3>
        <Problems diagnostics={project.diagnostics} />
      </section>
    </div>
  );
};
