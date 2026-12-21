import type { UiContext } from "@riocomposer/sdk";
import { useCallback, useEffect, useState } from "react";
import { type ProjectView, RIO_CHANGED, type RioState } from "./protocol";

/** The open workspace and the selected project, kept current as files and operations change them. */
export const useRio = (ctx: UiContext) => {
  const [state, setState] = useState<RioState | undefined>();
  const [project, setProject] = useState<ProjectView | undefined>();
  const [error, setError] = useState<string | undefined>();

  const load = useCallback(async () => {
    try {
      const next = await ctx.host.call<RioState>("state");
      setState(next);
      setProject(
        next.selected
          ? await ctx.host.call<ProjectView>("project", next.selected)
          : undefined,
      );
      setError(undefined);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [ctx]);

  useEffect(() => {
    void load();
    const subscription = ctx.host.on(RIO_CHANGED, () => void load());
    return () => subscription.dispose();
  }, [ctx, load]);

  /** Resolves once this widget shows the result, so a drag's preview can be dropped then without the old place showing for a frame. */
  const run = useCallback(
    (command: string, args?: unknown) =>
      ctx.commands.execute(command, args).then(
        async (result) => {
          await load();
          return result;
        },
        (e) => ctx.notify((e as Error).message, "error"),
      ),
    [ctx, load],
  );

  return { state, project, error, run };
};
