import { contextBridge, ipcRenderer } from "electron";
import {
  EVENT_CHANNEL,
  type HostBridge,
  INVOKE_CHANNEL,
} from "../common/host-contract";

type Listener = (payload: unknown) => void;
const listeners = new Map<string, Set<Listener>>();

ipcRenderer.on(EVENT_CHANNEL, (_event, name: string, payload: unknown) => {
  for (const listener of listeners.get(name) ?? []) listener(payload);
});

const bridge: HostBridge = {
  invoke: (method, args) => ipcRenderer.invoke(INVOKE_CHANNEL, method, args),
  on: (event, listener) => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(listener);
    return () => set.delete(listener);
  },
};

contextBridge.exposeInMainWorld("riocomposerHost", bridge);
