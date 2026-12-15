import type { AgentChatPromptsApi, AgentPromptChip } from "@riocomposer/sdk";
import { cn, Markdown, Skeleton } from "@riocomposer/ui";
import { MessageSquareText, ScrollText, X } from "lucide-react";
import { useEffect, useState } from "react";

const PLACEMENT_NOTE = {
  system: "Part of the agent's system prompt while it is here.",
  message: "Goes in front of your next message, once.",
};

/**
 * The prompts shaping this conversation, as tags: the agent's own, the view's,
 * and the one you chose. Click a tag to read it; the x removes the ones that
 * can be removed.
 */
export const PromptTags = ({ prompts }: { prompts: AgentChatPromptsApi }) => {
  const [chips, setChips] = useState<AgentPromptChip[]>(() => prompts.list());
  const [openId, setOpenId] = useState<string | undefined>();
  const [text, setText] = useState<string | undefined>();

  useEffect(() => {
    const sync = () => setChips(prompts.list());
    sync();
    const subscription = prompts.onDidChange(sync);
    return () => subscription.dispose();
  }, [prompts]);

  const open = chips.find((chip) => chip.id === openId);

  useEffect(() => {
    if (openId && !open) setOpenId(undefined);
  }, [openId, open]);

  useEffect(() => {
    if (!openId) return;
    let current = true;
    setText(undefined);
    prompts.read(openId).then(
      (value) => current && setText(value),
      (error) =>
        current &&
        setText(
          `Could not read this prompt: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
    return () => {
      current = false;
    };
  }, [prompts, openId]);

  if (chips.length === 0) return null;
  return (
    <div className="mb-2 flex flex-col gap-2" data-testid="prompts">
      {open && (
        <div className="flex max-h-72 flex-col overflow-hidden rounded-md border bg-muted/30">
          <div className="flex items-center gap-2 border-b px-3 py-1.5 text-xs">
            <span className="font-medium">{open.label}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">
              {open.removable
                ? PLACEMENT_NOTE[open.placement]
                : `${PLACEMENT_NOTE[open.placement]} It cannot be removed.`}
            </span>
            <button
              type="button"
              aria-label="Close"
              className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => setOpenId(undefined)}
            >
              <X size={12} />
            </button>
          </div>
          <div className="selectable min-h-0 flex-1 overflow-y-auto px-3 py-2 text-sm">
            {text === undefined ? (
              <div className="flex flex-col gap-2" role="status">
                <Skeleton className="h-3.5 w-3/4" />
                <Skeleton className="h-3.5 w-full" />
                <Skeleton className="h-3.5 w-2/3" />
              </div>
            ) : (
              <Markdown text={text} />
            )}
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-1.5">
        {chips.map((chip) => (
          <span
            key={chip.id}
            className={cn(
              "inline-flex max-w-full select-none items-center gap-1 rounded-md border bg-muted/60 py-0.5 pl-1.5 text-xs",
              chip.removable ? "pr-1" : "pr-2",
              chip.id === openId && "border-foreground/40 bg-muted",
            )}
          >
            <button
              type="button"
              aria-expanded={chip.id === openId}
              title={`${chip.label}: click to read`}
              className="inline-flex min-w-0 cursor-pointer items-center gap-1"
              onClick={() =>
                setOpenId(chip.id === openId ? undefined : chip.id)
              }
            >
              {chip.placement === "system" ? (
                <ScrollText
                  size={11}
                  className="shrink-0 text-muted-foreground"
                />
              ) : (
                <MessageSquareText
                  size={11}
                  className="shrink-0 text-muted-foreground"
                />
              )}
              <span className="truncate">{chip.label}</span>
            </button>
            {chip.removable && (
              <button
                type="button"
                aria-label={`Remove ${chip.label}`}
                className="cursor-pointer rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => prompts.remove(chip.id)}
              >
                <X size={11} />
              </button>
            )}
          </span>
        ))}
      </div>
    </div>
  );
};
