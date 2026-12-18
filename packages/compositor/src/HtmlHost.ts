/** One HTML layer that needs a new picture. */
export type HtmlCaptureRequest = {
  clipId: string;
  page: string;
  scripts: boolean;
  params: Record<string, unknown>;
  time: number;
  progress: number;
};

/** A picture for each clip, or why there is none. */
export type HtmlPictures = Map<string, ImageBitmap | string>;

/** Turns HTML pages into pictures for the compositor (ADR 0028). */
export type HtmlCapture = {
  /** `live` is every HTML clip in the frame, so pages no longer used can be dropped. */
  capture(
    width: number,
    height: number,
    requests: HtmlCaptureRequest[],
    live: string[],
  ): Promise<HtmlPictures>;
  dispose(): void;
};

export type HtmlHostOptions = {
  /** The host page's URL, on the same origin as the clip pages. */
  url: string;
  /** Where its hidden iframe goes. Default `document.body`. */
  parent?: HTMLElement;
};

type FrameReply = {
  type: "frame";
  id: number;
  pictures: { clipId: string; bitmap?: ImageBitmap; error?: string }[];
  capture: "canvas" | "fallback";
  fallbackReason: string;
};

/**
 * Draws HTML clips in a host page served next to them, in a hidden 1×1
 * iframe: Chromium has to render the page for HTML-in-canvas to paint, and
 * the clips must be same-origin with it to be drawn at all.
 */
export class HtmlHost implements HtmlCapture {
  /** How pages are captured: HTML-in-canvas, or the serializing fallback. */
  mode: "canvas" | "fallback" | undefined;
  fallbackReason = "";
  private readonly iframe: HTMLIFrameElement;
  private readonly port: Promise<MessagePort>;
  private readonly waiting = new Map<number, (reply: FrameReply) => void>();
  private nextId = 1;
  private disposed = false;

  constructor(options: HtmlHostOptions) {
    const iframe = document.createElement("iframe");
    // Chromium sends a frame about once a second to a frame whose output is
    // not drawn on screen (transparent, hidden, covered or off-screen), and
    // HTML-in-canvas paints only on frames (ADR 0028). So it is drawn: one
    // pixel, opaque, on top; the host page keeps that pixel transparent.
    iframe.style.cssText =
      "position:fixed;left:0;top:0;width:1px;height:1px;border:0;pointer-events:none;z-index:2147483647;background:transparent";
    iframe.setAttribute("aria-hidden", "true");
    iframe.tabIndex = -1;
    this.iframe = iframe;
    this.port = new Promise<MessagePort>((resolve, reject) => {
      const timer = setTimeout(
        () =>
          reject(
            new Error(
              `The HTML clip host page did not load from ${options.url}.`,
            ),
          ),
        15000,
      );
      iframe.addEventListener(
        "load",
        () => {
          const channel = new MessageChannel();
          channel.port1.onmessage = (event) => {
            const data = event.data as
              | FrameReply
              | {
                  type: "ready";
                  capture: "canvas" | "fallback";
                  fallbackReason: string;
                };
            if (data.type === "ready") {
              clearTimeout(timer);
              this.mode = data.capture;
              this.fallbackReason = data.fallbackReason;
              resolve(channel.port1);
              return;
            }
            this.mode = data.capture;
            this.fallbackReason = data.fallbackReason;
            this.waiting.get(data.id)?.(data);
            this.waiting.delete(data.id);
          };
          iframe.contentWindow?.postMessage({ type: "rio-html-connect" }, "*", [
            channel.port2,
          ]);
        },
        { once: true },
      );
    });
    this.port.catch(() => undefined);
    iframe.src = options.url;
    (options.parent ?? document.body).appendChild(iframe);
  }

  async capture(
    width: number,
    height: number,
    requests: HtmlCaptureRequest[],
    live: string[],
  ): Promise<HtmlPictures> {
    if (this.disposed) throw new Error("The HTML clip host was closed.");
    const port = await this.port;
    if (this.disposed) throw new Error("The HTML clip host was closed.");
    const id = this.nextId++;
    const reply = await new Promise<FrameReply>((resolve, reject) => {
      // A page that never answers must not stall the viewport or an export.
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        reject(new Error("The HTML clips took over 30 s to draw."));
      }, 30000);
      this.waiting.set(id, (r) => {
        clearTimeout(timer);
        resolve(r);
      });
      port.postMessage({ type: "frame", id, width, height, requests, live });
    });
    const out: HtmlPictures = new Map();
    for (const p of reply.pictures)
      out.set(p.clipId, p.bitmap ?? p.error ?? "No picture.");
    return out;
  }

  dispose(): void {
    this.disposed = true;
    void this.port.then((port) => {
      port.postMessage({ type: "dispose" });
      port.close();
    });
    for (const resolve of this.waiting.values())
      resolve({
        type: "frame",
        id: 0,
        pictures: [],
        capture: this.mode ?? "canvas",
        fallbackReason: "",
      });
    this.waiting.clear();
    // Its pages are dropped a task later, like any page leaving the capture canvas (ADR 0028).
    setTimeout(() => this.iframe.remove(), 50);
  }
}
