import { randomUUID } from "node:crypto";
import type {
  HostEvents,
  HostMethodHandlers,
  RendererMethods,
} from "../../common/host-contract";

/**
 * Moves messages between the host and one UI. Electron IPC today; a
 * WebSocket transport would implement the same two functions.
 */
export type ServerTransport = {
  onInvoke(
    handler: (method: string, args: unknown[]) => Promise<unknown>,
  ): void;
  send(event: string, payload: unknown): void;
};

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
};

export class HostServer {
  private handlers: Partial<HostMethodHandlers> = {};
  private pending = new Map<string, PendingRequest>();
  private transport: ServerTransport | undefined;

  constructor() {
    this.handlers["renderer.respond"] = (requestId, result) => {
      const request = this.pending.get(requestId);
      if (!request) return;
      this.pending.delete(requestId);
      clearTimeout(request.timer);
      if (result.ok) {
        request.resolve(result.value);
      } else {
        request.reject(new Error(result.error));
      }
    };
  }

  connect(transport: ServerTransport): void {
    this.transport = transport;
    transport.onInvoke(async (method, args) => {
      const handler = this.handlers[method as keyof HostMethodHandlers] as
        | ((...a: unknown[]) => unknown)
        | undefined;
      if (!handler) throw new Error(`Unknown host method: ${method}`);
      return handler(...args);
    });
  }

  handle(handlers: Partial<HostMethodHandlers>): void {
    Object.assign(this.handlers, handlers);
  }

  emit<K extends keyof HostEvents>(event: K, payload: HostEvents[K]): void {
    this.transport?.send(event, payload);
  }

  /** Asks the UI to do something only it can do (layout, dialogs, commands). */
  requestRenderer<K extends keyof RendererMethods>(
    method: K,
    ...args: Parameters<RendererMethods[K]>
  ): Promise<Awaited<ReturnType<RendererMethods[K]>>> {
    if (!this.transport) {
      return Promise.reject(new Error("No UI is connected"));
    }
    const requestId = randomUUID();
    const interactive =
      method.startsWith("dialogs.") ||
      method.startsWith("approvals.") ||
      method === "commands.runLocal";
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => {
          this.pending.delete(requestId);
          reject(new Error(`UI did not answer ${method} in time`));
        },
        interactive ? 10 * 60_000 : 15_000,
      );
      this.pending.set(requestId, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      this.emit("renderer.request", { requestId, method, args });
    });
  }
}
