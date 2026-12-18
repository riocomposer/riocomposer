import { IN_APP_AGENT } from "@riocomposer/sdk";
import { ApprovalCard } from "@riocomposer/ui";
import { useEffect, useState } from "react";
import { useWorkbench } from "../WorkbenchContext";

const sourceOf = (from: string) =>
  from === "mcp"
    ? "Asked by an agent connected over MCP"
    : from === "rio-dev"
      ? "Asked by Claude Code (rio-dev)"
      : `Asked by ${from}`;

/**
 * Cards from agents outside the app (ADR 0030), in the bottom-right corner so
 * they show whatever the layout is, with no chat open and no model set up.
 */
export const AgentApprovals = () => {
  const { workbench } = useWorkbench();
  const theirs = () =>
    workbench.approvals.list().filter((r) => r.from !== IN_APP_AGENT);
  const [requests, setRequests] = useState(theirs);
  useEffect(() => {
    const sync = () =>
      setRequests(
        workbench.approvals.list().filter((r) => r.from !== IN_APP_AGENT),
      );
    sync();
    const subscription = workbench.approvals.onDidChange(sync);
    return () => subscription.dispose();
  }, [workbench]);
  if (requests.length === 0) return null;
  return (
    <section
      aria-label="Agent requests"
      className="fixed right-4 bottom-9 z-40 flex max-h-[70vh] w-96 flex-col justify-end gap-2 overflow-y-auto"
    >
      {requests.map((request) => (
        <ApprovalCard
          key={request.id}
          className="bg-background shadow-lg"
          title={request.title}
          items={request.items}
          selectable={request.selectable}
          source={sourceOf(request.from)}
          onAnswer={(accepted) =>
            workbench.approvals.resolve(request.id, accepted)
          }
        />
      ))}
    </section>
  );
};
