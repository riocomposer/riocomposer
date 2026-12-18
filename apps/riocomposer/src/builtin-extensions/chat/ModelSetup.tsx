import type { AgentBackendStatus } from "@riocomposer/sdk";
import { Button, ButtonBar, Callout } from "@riocomposer/ui";

export type ModelSetupProps = {
  /** The agent being set up, as checked now. Undefined while that is still running. */
  status?: AgentBackendStatus;
  /** The agent that runs the chats now, e.g. "Claude Code". */
  backend?: string;
  /** What the agent itself says to do. */
  hint?: string;
  error?: string;
  onCheck: () => void;
  /** Sign in to a provider, for agents that do it from here. */
  onConnect?: () => void;
  onSwitch: () => void;
};

export const ModelSetup = ({
  status,
  backend,
  hint,
  error,
  onCheck,
  onConnect,
  onSwitch,
}: ModelSetupProps) => (
  <div className="flex h-full justify-center overflow-auto p-6">
    <div className="flex w-full max-w-md flex-col gap-4">
      <div>
        <h2 className="font-semibold">
          {status?.name ?? backend ?? "Set up the agent"}
        </h2>
        <p
          className={
            status?.state === "ready"
              ? "text-sm text-success"
              : status?.state === "unavailable"
                ? "text-destructive text-sm"
                : "text-sm text-warning"
          }
        >
          {status?.summary ?? hint ?? "Checking…"}
        </p>
        {status && (
          <p className="mt-1 text-muted-foreground text-sm">
            {status.description}
          </p>
        )}
      </div>
      {error && <Callout variant="danger">{error}</Callout>}
      {status && status.steps.length > 0 && (
        <ol className="flex flex-col gap-3 text-sm">
          {status.steps.map((step, index) => (
            <li key={step.text} className="flex flex-col gap-1.5">
              <span>
                <span className="mr-2 text-muted-foreground">{index + 1}.</span>
                {step.text}
              </span>
              {step.command && (
                <span className="flex items-center gap-2 rounded bg-muted px-2 py-1.5 font-mono text-xs">
                  <code className="min-w-0 flex-1 break-all">
                    {step.command}
                  </code>
                  <Button
                    title={`Copy ${step.command}`}
                    onClick={() =>
                      void navigator.clipboard.writeText(step.command ?? "")
                    }
                  >
                    Copy
                  </Button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {!status && hint && (
        <p className="text-muted-foreground text-sm">{hint}</p>
      )}
      <ButtonBar>
        <Button onClick={onCheck}>Check now</Button>
        {onConnect && <Button onClick={onConnect}>Connect…</Button>}
        <Button onClick={onSwitch}>Switch agent…</Button>
      </ButtonBar>
    </div>
  </div>
);
