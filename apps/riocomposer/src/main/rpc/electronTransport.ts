import { ipcMain, type WebContents } from "electron";
import { EVENT_CHANNEL, INVOKE_CHANNEL } from "../../common/host-contract";
import type { ServerTransport } from "./HostServer";

type InvokeHandler = (method: string, args: unknown[]) => Promise<unknown>;

const handlers = new Map<WebContents, InvokeHandler>();
let installed = false;

/** One IPC handler for every view; each message goes to its sender's server. */
const installRouter = () => {
  if (installed) return;
  installed = true;
  ipcMain.handle(INVOKE_CHANNEL, (event, method: string, args: unknown[]) => {
    const handler = handlers.get(event.sender);
    if (!handler) throw new Error("Rejected IPC from an unknown sender");
    return handler(method, args);
  });
};

export const createElectronTransport = (
  contents: WebContents,
): ServerTransport => {
  installRouter();
  contents.once("destroyed", () => handlers.delete(contents));
  return {
    onInvoke(handler) {
      handlers.set(contents, handler);
    },
    send(event, payload) {
      if (!contents.isDestroyed()) {
        contents.send(EVENT_CHANNEL, event, payload);
      }
    },
  };
};
