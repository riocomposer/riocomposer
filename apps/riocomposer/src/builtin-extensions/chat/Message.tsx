import type { ChatMessage, ChatPart } from "@riocomposer/sdk";
import { ActivityIndicator, cn, Markdown } from "@riocomposer/ui";
import {
  Brain,
  Check,
  ChevronRight,
  CircleAlert,
  Paperclip,
  Wrench,
} from "lucide-react";
import { memo, useState } from "react";
import { splitPrompts } from "../../common/agentPrompts";
import { toDataUrl } from "./images";
import { partGap } from "./spacing";

export const Message = memo(({ message }: { message: ChatMessage }) => {
  if (message.role === "user") {
    const { text, labels } = splitPrompts(
      message.parts.map((p) => (p.type === "text" ? p.text : "")).join("\n"),
    );
    const images = message.parts.filter((p) => p.type === "image");
    return (
      <div className="selectable flex gap-2 rounded-md bg-muted/60 px-3.5 py-2.5 text-sm">
        <span className="select-none text-muted-foreground">›</span>
        <div className="flex min-w-0 flex-col gap-2">
          {labels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {labels.map((label) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 rounded border bg-background/60 px-1.5 py-0.5 text-muted-foreground text-xs"
                >
                  <Paperclip size={11} /> {label}
                </span>
              ))}
            </div>
          )}
          <p className="whitespace-pre-wrap">{text}</p>
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {images.map((image, index) => (
                <ImageThumb
                  // biome-ignore lint/suspicious/noArrayIndexKey: images have no identity and never reorder
                  key={index}
                  part={image}
                  label={`Image ${index + 1}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col px-1">
      {message.parts.map((part, index) => (
        <div
          key={part.type === "toolCall" ? part.toolCallId : index}
          className={
            index ? partGap(message.parts[index - 1], part) : undefined
          }
        >
          <Part part={part} />
        </div>
      ))}
      {message.error && (
        <div
          className={cn(
            "flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-destructive text-sm",
            message.parts.length > 0 && "mt-4",
          )}
        >
          <CircleAlert size={16} className="mt-0.5 shrink-0" />
          <span className="selectable whitespace-pre-wrap">
            {message.error}
          </span>
        </div>
      )}
    </div>
  );
});

const Part = ({ part }: { part: ChatPart }) => {
  if (part.type === "text")
    return part.text.trim() ? <Markdown text={part.text} /> : null;
  if (part.type === "thinking") return <Thinking text={part.text} />;
  if (part.type === "image") return <ImageThumb part={part} label="Image" />;
  return <ToolCall part={part} />;
};

const ImageThumb = ({
  part,
  label,
}: {
  part: Extract<ChatPart, { type: "image" }>;
  label: string;
}) => (
  <img
    src={toDataUrl(part)}
    alt={label}
    title={label}
    className="max-h-40 max-w-full rounded border object-contain"
  />
);

const Thinking = ({ text }: { text: string }) => {
  const [open, setOpen] = useState(false);
  if (!text.trim()) return null;
  return (
    <div className="text-muted-foreground text-xs">
      <button
        type="button"
        className="flex cursor-pointer items-center gap-1.5 hover:text-foreground"
        onClick={() => setOpen(!open)}
      >
        <Brain size={13} />
        <span>Thinking</span>
        <ChevronRight
          size={12}
          className={cn("transition-transform", open && "rotate-90")}
        />
      </button>
      {open && (
        <p className="selectable mt-1 whitespace-pre-wrap border-l-2 pl-3 italic">
          {text}
        </p>
      )}
    </div>
  );
};

const summarizeArgs = (toolName: string, args: unknown): string => {
  if (!args || typeof args !== "object") return "";
  const a = args as Record<string, unknown>;
  if (Array.isArray(a.changes))
    return a.changes.map((change) => change?.path).join(", ");
  const pick =
    a.command ??
    a.path ??
    a.file_path ??
    a.id ??
    a.widgetId ??
    a.pattern ??
    a.query;
  if (typeof pick === "string")
    return pick.length > 90 ? `${pick.slice(0, 90)}…` : pick;
  const json = JSON.stringify(args);
  return toolName && json !== "{}"
    ? json.length > 90
      ? `${json.slice(0, 90)}…`
      : json
    : "";
};

const ToolCall = ({
  part,
}: {
  part: Extract<ChatPart, { type: "toolCall" }>;
}) => {
  const [open, setOpen] = useState(false);
  const summary = summarizeArgs(part.toolName, part.args);
  const output = part.output ?? "";
  const files: Record<string, string> = {
    list_files: "List files",
    search_files: "Search files",
    read_file: "Read",
    edit_file: "Edit",
    write_file: "Write",
    apply_file_changes: "Change files",
    undo_file_changes: "Undo file changes",
  };
  const label = files[part.toolName];
  return (
    <div className="rounded-md border bg-background/40 text-xs">
      <button
        type="button"
        className="flex w-full cursor-pointer items-center gap-2 px-3 py-2 text-left"
        onClick={() => setOpen(!open)}
      >
        <StatusIcon status={part.status} />
        <span className="font-medium font-mono">{label ?? part.toolName}</span>
        <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground">
          {summary}
        </span>
        {part.durationMs !== undefined && (
          <span className="text-muted-foreground">
            {(part.durationMs / 1000).toFixed(1)}s
          </span>
        )}
        <ChevronRight
          size={12}
          className={cn("shrink-0 transition-transform", open && "rotate-90")}
        />
      </button>
      {open && (
        <div className="space-y-2 border-t px-3 py-2.5">
          {(!label || !output || part.status === "error") && (
            <pre className="selectable max-h-48 overflow-auto whitespace-pre-wrap font-mono text-muted-foreground">
              {JSON.stringify(part.args, null, 2)}
            </pre>
          )}
          {output && (
            <pre
              className={cn(
                "selectable max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted p-2 font-mono",
                part.status === "error" && "text-destructive",
              )}
            >
              {!label && output.length > 8000
                ? `${output.slice(0, 8000)}\n… (${output.length - 8000} more characters)`
                : output}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};

const StatusIcon = ({ status }: { status: string }) => {
  if (status === "running" || status === "pending") {
    return <ActivityIndicator size="xs" />;
  }
  if (status === "error")
    return <CircleAlert size={13} className="shrink-0 text-destructive" />;
  if (status === "done")
    return <Check size={13} className="shrink-0 text-success" />;
  return <Wrench size={13} className="shrink-0" />;
};
