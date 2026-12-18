import type { ApprovalItem } from "@riocomposer/core";
import { Check, ShieldQuestion } from "lucide-react";
import { useState } from "react";
import { cn } from "../../styling/cn";
import { Button } from "../buttons/Button/Button";
import { ButtonBar } from "../buttons/ButtonBar/ButtonBar";
import { Toggle } from "../toggle/Toggle";

export type ApprovalCardProps = {
  title: string;
  items: ApprovalItem[];
  /** Each item can be ticked on its own (a proposal); otherwise it is all or nothing. */
  selectable: boolean;
  /** Who is asking, when it is not the chat it is shown in, e.g. "An agent over MCP". */
  source?: string;
  /** With the indexes of the items accepted; none is a no. */
  onAnswer: (accepted: number[]) => void;
  className?: string;
};

/** What an agent wants to do and needs a yes for (ADR 0030). Nothing happens until OK. */
export const ApprovalCard = ({
  title,
  items,
  selectable,
  source,
  onAnswer,
  className,
}: ApprovalCardProps) => {
  const [ticked, setTicked] = useState(() => items.map((_, index) => index));
  return (
    <section
      aria-label={`Approve: ${title}`}
      className={cn(
        "flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm",
        className,
      )}
    >
      <div className="flex items-center gap-2 font-medium">
        <ShieldQuestion size={15} className="shrink-0 text-warning" />
        <span className="min-w-0">{title}</span>
      </div>
      {source && (
        <div className="-mt-1 text-muted-foreground text-xs">{source}</div>
      )}
      <ul className="flex flex-col gap-1.5">
        {items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the items are a fixed list
          <li key={index} className="flex items-start gap-2">
            {selectable && (
              <Toggle
                size="sm"
                className="mt-0.5 size-5 min-w-5 shrink-0 border p-0"
                aria-label={item.title}
                pressed={ticked.includes(index)}
                onPressedChange={(on) =>
                  setTicked(
                    on ? [...ticked, index] : ticked.filter((i) => i !== index),
                  )
                }
              >
                {ticked.includes(index) && <Check size={12} />}
              </Toggle>
            )}
            <div className="min-w-0">
              <div className="selectable break-words">{item.title}</div>
              {item.why && (
                <div className="text-muted-foreground text-xs">{item.why}</div>
              )}
              {item.detail && (
                <pre className="selectable mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-1.5 font-mono text-xs">
                  {item.detail}
                </pre>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ButtonBar>
        <Button onClick={() => onAnswer([])}>Cancel</Button>
        <Button
          disabled={selectable && ticked.length === 0}
          onClick={() => onAnswer(selectable ? ticked : [0])}
        >
          OK
        </Button>
      </ButtonBar>
    </section>
  );
};
