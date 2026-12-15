import { contextBridge, ipcRenderer } from "electron";
import type { RiocomposerApi } from "./api";

const api: RiocomposerApi = {
  platform: process.platform,
  getVersion: () => ipcRenderer.invoke("app:get-version"),
};

contextBridge.exposeInMainWorld("riocomposer", api);
