import type { UiContext } from "@riocomposer/sdk";
import { Button, ButtonBar, Callout } from "@riocomposer/ui";

export type ModelSetupProps = {
  ctx: UiContext;
  onConnect: () => void;
  /** The backend that runs the chats, e.g. "Claude Code". */
  backend?: string;
  /** What to do, as the backend says. */
  hint?: string;
  error?: string;
};

export const ModelSetup = ({
  ctx,
  onConnect,
  backend,
  hint,
  error,
}: ModelSetupProps) => (
  <div className="flex h-full justify-center overflow-auto p-6">
    <div className="flex w-full max-w-md flex-col gap-4">
      <div>
        <h2 className="font-semibold">
          {backend ? `Set up ${backend}` : "Set up the agent"}
        </h2>
        <p className="text-muted-foreground text-sm">
          {hint ??
            "The agent needs a model it can run. Pick an agent under agent.backend in Settings."}
        </p>
        <p className="mt-2 text-muted-foreground text-sm">
          Another agent can run the chats instead: set agent.backend in
          Settings.
        </p>
      </div>
      {error && <Callout variant="danger">{error}</Callout>}
      <ButtonBar>
        <Button onClick={onConnect}>Connect…</Button>
        <Button
          onClick={() => void ctx.commands.execute("workbench.openSettings")}
        >
          Open Settings
        </Button>
      </ButtonBar>
    </div>
  </div>
);
