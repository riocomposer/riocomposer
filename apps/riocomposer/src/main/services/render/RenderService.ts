import type { FileHandle } from "node:fs/promises";
import { mkdir, open, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import type {
  RenderOptions,
  RenderRequest,
  RenderResult,
} from "@riocomposer/sdk/host";
import { BrowserWindow, ipcMain } from "electron";
import {
  RENDER_CHANNELS,
  type RenderOutcome,
} from "../../../common/render-contract";

export type RenderServiceDeps = {
  preloadPath: string;
  page: { url: string } | { file: string };
};

type Job = {
  request: RenderRequest;
  options: RenderOptions;
  file?: FileHandle;
  settle: (outcome: RenderOutcome) => void;
};

/**
 * Runs render jobs, each in its own hidden window on the render page, which
 * draws with the viewport's compositor. A video is written beside its final
 * path and moved there only when it is complete.
 */
export class RenderService {
  private readonly jobs = new Map<number, Job>();

  constructor(private readonly deps: RenderServiceDeps) {
    const job = (sender: Electron.WebContents) => {
      const found = this.jobs.get(sender.id);
      if (!found) throw new Error("This window has no render job.");
      return found;
    };
    ipcMain.handle(RENDER_CHANNELS.job, (e) => job(e.sender).request);
    ipcMain.handle(
      RENDER_CHANNELS.write,
      async (e, data: Uint8Array, position: number) => {
        const { file } = job(e.sender);
        if (!file) throw new Error("This job does not write a video.");
        await file.write(data, 0, data.byteLength, position);
      },
    );
    ipcMain.on(RENDER_CHANNELS.progress, (e, done: number) =>
      this.jobs.get(e.sender.id)?.options.onProgress?.(done),
    );
    ipcMain.on(RENDER_CHANNELS.finish, (e, outcome: RenderOutcome) =>
      this.jobs.get(e.sender.id)?.settle(outcome),
    );
  }

  async run(
    request: RenderRequest,
    options: RenderOptions = {},
  ): Promise<RenderResult> {
    options.signal?.throwIfAborted();
    const { output } = request;
    const partial = output.kind === "video" ? `${output.path}.part` : undefined;
    if (partial) await mkdir(dirname(partial), { recursive: true });
    const file = partial ? await open(partial, "w") : undefined;
    const window = new BrowserWindow({
      show: false,
      width: 320,
      height: 240,
      webPreferences: {
        preload: this.deps.preloadPath,
        backgroundThrottling: false,
      },
    });
    const id = window.webContents.id;
    let succeeded = false;
    try {
      const outcome = await new Promise<RenderOutcome>((resolve) => {
        const settle = (o: RenderOutcome) => {
          this.jobs.delete(id);
          resolve(o);
        };
        this.jobs.set(id, { request, options, file, settle });
        options.signal?.addEventListener("abort", () =>
          settle({ ok: false, error: "The render was cancelled." }),
        );
        window.webContents.on("render-process-gone", (_e, details) =>
          settle({
            ok: false,
            error: `The render window stopped (${details.reason}).`,
          }),
        );
        window.webContents.on("console-message", (event) => {
          if (event.level === "error") console.error("[render]", event.message);
        });
        const loaded =
          "url" in this.deps.page
            ? window.loadURL(this.deps.page.url)
            : window.loadFile(this.deps.page.file);
        loaded.catch((error: Error) =>
          settle({ ok: false, error: error.message }),
        );
      });
      if (!outcome.ok) throw new Error(outcome.error);
      succeeded = true;
      return outcome.result;
    } finally {
      this.jobs.delete(id);
      if (!window.isDestroyed()) window.destroy();
      await file?.close();
      if (partial && output.kind === "video") {
        if (succeeded) await rename(partial, output.path);
        else await rm(partial, { force: true });
      }
    }
  }
}
