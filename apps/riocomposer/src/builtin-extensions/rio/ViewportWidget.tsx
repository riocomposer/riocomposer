import {
  Compositor,
  HtmlHost,
  type RenderStats,
} from "@riocomposer/compositor";
import type { WidgetProps } from "@riocomposer/sdk";
import { evaluate, frameAt } from "@riocomposer/timeline";
import { Button } from "@riocomposer/ui";
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { HTML_HOST_URL } from "../../common/fileUrl";
import { editorState, useEditorState } from "./editorState";
import { assetLoader, useProjectModules } from "./rendererModules";
import { resolveProject, viewCompositions } from "./resolveProject";
import { useRio } from "./useRio";

const clock = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${String(m).padStart(2, "0")}:${s.toFixed(2).padStart(5, "0")}`;
};

/** The frame at the playhead, drawn by the same compositor that exports. */
export const ViewportWidget = ({ ctx, isFocused }: WidgetProps) => {
  const { state, project, run } = useRio(ctx);
  const editor = useEditorState();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const busy = useRef(false);
  const queued = useRef(false);
  const [stats, setStats] = useState<RenderStats | undefined>();
  const [error, setError] = useState<string | undefined>();
  const modules = useProjectModules(ctx, project?.name, project);
  const modulesRef = useRef(modules);
  modulesRef.current = modules;
  const [compositor, setCompositor] = useState<Compositor | undefined>();
  const file = project?.file;
  const dir = project?.dir;
  const root = project?.root;

  const resolved = useMemo(
    () => (project ? resolveProject(project) : undefined),
    [project],
  );
  const compositions = useMemo(
    () => (project ? viewCompositions(project) : {}),
    [project],
  );

  useEffect(() => {
    // Each composition has its own playhead and selection: opening one starts at 0.
    if (project && file)
      editorState.setProject(
        `${project.name}/${project.composition}`,
        project.duration,
        file.fps,
      );
  }, [project, file]);

  // The compositor lives as long as the canvas and the video's size: an edit hands the
  // viewport a new project object, and rebuilding the GPU state for it would blank the frame.
  const width = file?.width;
  const height = file?.height;
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !width || !height) return;
    try {
      const compositor = new Compositor(canvas, { width, height });
      compositor.setModules(modulesRef.current.lookup);
      const html = new HtmlHost({ url: HTML_HOST_URL });
      compositor.setHtml(html);
      setCompositor(compositor);
      setError(undefined);
      return () => {
        compositor.dispose();
        html.dispose();
        setCompositor(undefined);
      };
    } catch (e) {
      setError((e as Error).message);
    }
  }, [width, height]);

  useEffect(() => {
    compositor?.setModules(modules.lookup);
  }, [compositor, modules]);

  useEffect(() => {
    if (compositor && dir && root)
      compositor.setAssets(assetLoader(ctx, dir, root));
  }, [ctx, dir, root, compositor]);

  /** What the next frame is drawn from: a frame queued while another draws must use the latest, not what was current when it was queued. */
  const latest = useRef<{
    timeline: NonNullable<typeof project>["timeline"];
    fps: number;
    resolved: typeof resolved;
    compositions: typeof compositions;
    time: number;
  }>(undefined);

  useEffect(() => {
    const timeline = project?.timeline;
    if (!compositor || !timeline || !file || !modules) return;
    latest.current = {
      timeline,
      fps: file.fps,
      resolved,
      compositions,
      time: editor.time,
    };
    const draw = async () => {
      if (busy.current) {
        queued.current = true;
        return;
      }
      const input = latest.current;
      if (!input?.timeline) return;
      busy.current = true;
      try {
        const frame = evaluate(input.timeline, input.time, {
          fps: input.fps,
          resolved: input.resolved,
          compositions: input.compositions,
        });
        setStats(
          await ctx.activity.track("drawing a frame", compositor.render(frame)),
        );
      } catch (e) {
        setError((e as Error).message);
      } finally {
        busy.current = false;
        if (queued.current && !editorState.get().playing) {
          queued.current = false;
          void draw();
        }
      }
    };
    void draw();
  }, [
    ctx,
    compositor,
    project,
    file,
    resolved,
    compositions,
    editor.time,
    modules,
  ]);

  useEffect(() => {
    if (!editor.playing) return;
    const playing = ctx.activity.begin("playback");
    return () => playing.dispose();
  }, [ctx, editor.playing]);

  useEffect(() => {
    if (!isFocused) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable=true]")) return;
      if (e.key === " ") {
        e.preventDefault();
        editorState.toggle();
      } else if (e.key === "ArrowRight") editorState.step(e.shiftKey ? 10 : 1);
      else if (e.key === "ArrowLeft") editorState.step(e.shiftKey ? -10 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isFocused]);

  if (!project || !file) {
    return (
      <p className="p-4 text-muted-foreground text-sm">
        Select a project to see it.
      </p>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-black/40 p-2">
        {state && !state.trusted && stats && stats.missing.length > 0 && (
          <div className="absolute inset-x-4 top-4 z-10 flex items-center gap-3 rounded border border-warning/50 bg-background/95 p-3 text-sm">
            <p className="flex-1">
              Clips using {stats.missing.join(", ")} are not drawn: Rio does not
              run this workspace's own modules until you trust it.
            </p>
            <Button onClick={() => run("rio.trustWorkspace")}>
              Trust Workspace
            </Button>
          </div>
        )}
        {error ? (
          <p className="text-destructive text-sm">{error}</p>
        ) : (
          <canvas
            ref={canvasRef}
            className="max-h-full max-w-full shadow-lg"
            style={{ aspectRatio: `${file.width} / ${file.height}` }}
          />
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1 border-t px-2 py-1">
        <Button
          size="icon"
          title="To the start"
          onClick={() => editorState.seek(0)}
        >
          <SkipBack />
        </Button>
        <Button
          size="icon"
          title="Previous frame (←)"
          onClick={() => editorState.step(-1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="icon"
          title={editor.playing ? "Pause (space)" : "Play (space)"}
          onClick={() => editorState.toggle()}
        >
          {editor.playing ? <Pause /> : <Play />}
        </Button>
        <Button
          size="icon"
          title="Next frame (→)"
          onClick={() => editorState.step(1)}
        >
          <ChevronRight />
        </Button>
        <div
          role="slider"
          tabIndex={-1}
          aria-label="Playhead"
          aria-valuemin={0}
          aria-valuemax={project.duration}
          aria-valuenow={editor.time}
          className="relative mx-2 h-2 flex-1 cursor-pointer rounded bg-muted"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const rect = e.currentTarget.getBoundingClientRect();
            editorState.seek(
              ((e.clientX - rect.left) / rect.width) * project.duration,
            );
          }}
          onPointerMove={(e) => {
            if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
            const rect = e.currentTarget.getBoundingClientRect();
            editorState.seek(
              ((e.clientX - rect.left) / rect.width) * project.duration,
            );
          }}
        >
          <div
            className="absolute inset-y-0 left-0 rounded bg-info"
            style={{
              width: `${project.duration ? (editor.time / project.duration) * 100 : 0}%`,
            }}
          />
        </div>
        <span className="selectable font-mono text-xs tabular-nums">
          {clock(editor.time)} / {clock(project.duration)} · f
          {frameAt(editor.time, file.fps)}
        </span>
        {stats && (
          <span
            className="ml-2 text-muted-foreground text-xs tabular-nums"
            title="Layers drawn this frame / layers on screen (the rest came from the layer cache), and the time it took"
          >
            {stats.drawn}/{stats.layers} drawn · {stats.ms.toFixed(1)} ms
            {stats.missing.length > 0 && (
              <span className="text-warning">
                {" "}
                · no module {stats.missing.join(", ")}
              </span>
            )}
            {stats.missingAssets.length > 0 && (
              <span className="text-warning">
                {" "}
                · missing {stats.missingAssets.join(", ")}
              </span>
            )}
            {stats.htmlErrors.length > 0 && (
              <span
                className="text-warning"
                title={stats.htmlErrors.join("\n")}
              >
                {" "}
                · {stats.htmlErrors.length} HTML clip
                {stats.htmlErrors.length > 1 ? "s" : ""} not drawn
              </span>
            )}
          </span>
        )}
      </div>
    </div>
  );
};
