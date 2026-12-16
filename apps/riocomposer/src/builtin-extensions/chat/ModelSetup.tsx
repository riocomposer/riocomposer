import type { UiContext } from "@riocomposer/sdk";
import { Button, Callout } from "@riocomposer/ui";

export type ModelSetupProps = {
  ctx: UiContext;
  error?: string;
};

export const ModelSetup = ({ ctx, error }: ModelSetupProps) => (
  <div className="flex h-full justify-center overflow-auto p-6">
    <div className="flex w-full max-w-md flex-col gap-4">
      <div>
        <h2 className="font-semibold">Connect your model endpoint</h2>
        <p className="text-muted-foreground text-sm">
          The agent needs a model. Log in to a provider with pi, or set an
          Anthropic-compatible endpoint under agent.endpoint in Settings.
        </p>
      </div>
      {error && <Callout variant="danger">{error}</Callout>}
      <Button
        onClick={() => void ctx.commands.execute("workbench.openSettings")}
      >
        Open Settings
      </Button>
    </div>
  </div>
);
