import { IN_APP_AGENT, type WidgetProps } from "@riocomposer/sdk";
import { ApprovalCard } from "@riocomposer/ui";
import { useEffect, useState } from "react";

/** What the in-app agent wants to do and needs a yes for. Other agents' cards are the workbench's. */
export const ApprovalCards = ({ ctx }: { ctx: WidgetProps["ctx"] }) => {
  const mine = () =>
    ctx.approvals.list().filter((request) => request.from === IN_APP_AGENT);
  const [requests, setRequests] = useState(mine);
  useEffect(() => {
    const sync = () =>
      setRequests(
        ctx.approvals.list().filter((request) => request.from === IN_APP_AGENT),
      );
    sync();
    const subscription = ctx.approvals.onDidChange(sync);
    return () => subscription.dispose();
  }, [ctx]);
  return (
    <>
      {requests.map((request) => (
        <ApprovalCard
          key={request.id}
          className="mb-2"
          title={request.title}
          items={request.items}
          selectable={request.selectable}
          onAnswer={(accepted) => ctx.approvals.resolve(request.id, accepted)}
        />
      ))}
    </>
  );
};
