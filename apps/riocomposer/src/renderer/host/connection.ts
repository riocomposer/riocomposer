import type { ActivityApi } from "@riocomposer/sdk";
import type {
  HostBridge,
  HostConnection,
  RendererMethods,
} from "../../common/host-contract";

declare global {
  interface Window {
    riocomposerHost: HostBridge;
  }
}

/** Every call to the host counts as activity until it answers (ADR 0029). */
export const createHostConnection = (
  bridge: HostBridge,
  activity: ActivityApi,
): HostConnection => ({
  invoke: (method, ...args) =>
    activity.track(`host ${method}`, bridge.invoke(method, args)) as never,
  on: (event, listener) =>
    bridge.on(event, listener as (payload: unknown) => void),
});

export type RendererHandlers = {
  [K in keyof RendererMethods]: (
    ...args: Parameters<RendererMethods[K]>
  ) => ReturnType<RendererMethods[K]> | Promise<ReturnType<RendererMethods[K]>>;
};

/** Answers the host's `renderer.request`s (the agent driving the UI). */
export const serveRendererRequests = (
  connection: HostConnection,
  handlers: RendererHandlers,
): (() => void) =>
  connection.on("renderer.request", async ({ requestId, method, args }) => {
    try {
      const handler = handlers[method] as (...a: unknown[]) => unknown;
      const value = await handler(...args);
      await connection.invoke("renderer.respond", requestId, {
        ok: true,
        value,
      });
    } catch (error) {
      await connection.invoke("renderer.respond", requestId, {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
