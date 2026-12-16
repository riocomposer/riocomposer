import type { StatusItemProps } from "@riocomposer/sdk";
import { cn } from "@riocomposer/ui";
import {
  CircleAlert,
  CircleCheck,
  CircleX,
  FolderTree,
  LoaderCircle,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import { useEditorState } from "./editorState";
import { useRio } from "./useRio";

const item =
  "flex h-6 cursor-pointer items-center gap-1 rounded px-2 hover:bg-muted hover:text-foreground";

/** The open workspace, and whether its own code may run. */
export const WorkspaceStatus = ({ ctx }: StatusItemProps) => {
  const { state, run } = useRio(ctx);
  if (!state) return null;
  if (!state.root)
    return (
      <button
        type="button"
        className={item}
        onClick={() => run("rio.openWorkspace")}
      >
        <FolderTree size={12} /> Open a workspace
      </button>
    );
  return (
    <>
      <button
        type="button"
        className={item}
        title={state.root}
        onClick={() => run("views.show", { widgetId: "rio.workspace" })}
      >
        <FolderTree size={12} /> {state.name}
      </button>
      {!state.trusted && (
        <button
          type="button"
          className={cn(item, "text-warning")}
          title="Rio does not run this workspace's own modules until you trust it."
          onClick={() => run("rio.trustWorkspace")}
        >
          <ShieldAlert size={12} /> Restricted
        </button>
      )}
    </>
  );
};

/** Errors and warnings across the workspace's projects, like VS Code's problem counts. */
export const ProblemsStatus = ({ ctx }: StatusItemProps) => {
  const { state, run } = useRio(ctx);
  if (!state?.root) return null;
  const errors = state.projects.reduce((n, p) => n + p.errors, 0);
  const warnings = state.projects.reduce((n, p) => n + p.warnings, 0);
  return (
    <button
      type="button"
      className={item}
      title="Problems: the selected project's are listed in the Inspector when no clip is selected"
      onClick={() => {
        void run("rio.selectClip", {});
        void run("layout.addWidget", { widgetId: "rio.inspector" });
      }}
    >
      <CircleAlert size={12} className={cn(errors > 0 && "text-destructive")} />{" "}
      {errors}
      <TriangleAlert
        size={12}
        className={cn("ml-1", warnings > 0 && "text-warning")}
      />{" "}
      {warnings}
    </button>
  );
};

/** The export running now (click to cancel), or how the last one went (click to show the file). */
export const ExportStatus = ({ ctx }: StatusItemProps) => {
  const { state, run } = useRio(ctx);
  const status = state?.export;
  if (!status) return null;
  const file = status.path.split("/").pop();
  if (status.state === "running")
    return (
      <button
        type="button"
        className={item}
        title={`Exporting to ${status.path}. Click to cancel.`}
        onClick={() => run("rio.cancelExport")}
      >
        <LoaderCircle size={12} className="animate-spin" /> Exporting{" "}
        {status.project} {Math.round(status.done * 100)}%
      </button>
    );
  if (status.state === "failed")
    return (
      <span className={cn(item, "cursor-default")} title={status.message}>
        <CircleX size={12} className="text-destructive" /> Export failed
      </span>
    );
  return (
    <button
      type="button"
      className={item}
      title={`${status.path}: click to show it in its folder`}
      onClick={() => void ctx.shell.showItemInFolder(status.path)}
    >
      <CircleCheck size={12} className="text-success" /> {file}
    </button>
  );
};

const clock = (t: number, fps: number) => {
  const whole = Math.floor(t);
  const frames = Math.round((t - whole) * fps);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}:${String(frames).padStart(2, "0")}`;
};

/** The playhead and the frame rate of the project being edited. */
export const PlayheadStatus = (_: StatusItemProps) => {
  const editor = useEditorState();
  if (!editor.project) return null;
  return (
    <span
      className="flex h-6 items-center gap-3 px-2 font-mono"
      title="Playhead (minutes:seconds:frames)"
    >
      <span>{clock(editor.time, editor.fps)}</span>
      <span className="font-sans">{editor.fps} fps</span>
    </span>
  );
};
