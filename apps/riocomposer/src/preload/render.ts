import { contextBridge, ipcRenderer } from "electron";
import { RENDER_CHANNELS, type RenderBridge } from "../common/render-contract";

const bridge: RenderBridge = {
  job: () => ipcRenderer.invoke(RENDER_CHANNELS.job),
  write: (data, position) =>
    ipcRenderer.invoke(RENDER_CHANNELS.write, data, position),
  progress: (done) => ipcRenderer.send(RENDER_CHANNELS.progress, done),
  finish: (outcome) => ipcRenderer.send(RENDER_CHANNELS.finish, outcome),
};

contextBridge.exposeInMainWorld("rioRender", bridge);
