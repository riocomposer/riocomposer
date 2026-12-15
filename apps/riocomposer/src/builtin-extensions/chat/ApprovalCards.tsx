import type { ApprovalRequest, WidgetProps } from "@riocomposer/sdk";
import { Button, ButtonBar, Toggle } from "@riocomposer/ui";
import { Check, ShieldQuestion } from "lucide-react";
import { useEffect, useState } from "react";

type CardProps = {
  ctx: WidgetProps["ctx"];
  request: ApprovalRequest;
};

const Card = ({ ctx, request }: CardProps) => {
  const [ticked, setTicked] = useState(() =>
    request.items.map((_, index) => index),
  );
  const answer = (accepted: number[]) =>
    ctx.approvals.resolve(request.id, accepted);
  return (
    <div className="mb-2 flex flex-col gap-2 rounded-md border border-warning/40 bg-warning/5 p-3 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <ShieldQuestion size={15} className="shrink-0 text-warning" />
        <span className="min-w-0">{request.title}</span>
      </div>
      <ul className="flex flex-col gap-1.5">
        {request.items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the items are a fixed list
          <li key={index} className="flex items-start gap-2">
            {request.selectable && (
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
                <pre className="selectable mt-1 max-h-32 overflow-auto whitespace-pre-wrap rounded bg-muted/50 p-1.5 font-mono text-xs">
                  {item.detail}
                </pre>
              )}
            </div>
          </li>
        ))}
      </ul>
      <ButtonBar>
        <Button onClick={() => answer([])}>Cancel</Button>
        <Button
          disabled={request.selectable && ticked.length === 0}
          onClick={() => answer(request.selectable ? ticked : [0])}
        >
          OK
        </Button>
      </ButtonBar>
    </div>
  );
};

/** What the agent wants to do and needs a yes for. Nothing happens until OK. */
export const ApprovalCards = ({ ctx }: { ctx: WidgetProps["ctx"] }) => {
  const [requests, setRequests] = useState(() => ctx.approvals.list());
  useEffect(() => {
    const sync = () => setRequests(ctx.approvals.list());
    sync();
    const subscription = ctx.approvals.onDidChange(sync);
    return () => subscription.dispose();
  }, [ctx]);
  return (
    <>
      {requests.map((request) => (
        <Card key={request.id} ctx={ctx} request={request} />
      ))}
    </>
  );
};
