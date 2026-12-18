/** Where the app serves the host page, on its file protocol (ADR 0028). */
export const HTML_HOST_PATH = "/__rio/html-host.html";

export type HtmlCaptureMode = "auto" | "fallback";

/**
 * The script of the host page. It loads clip pages as same-origin iframes,
 * sets their state, captures them with HTML-in-canvas (or by serializing them
 * into an SVG where that is missing or fails) and posts the pictures back.
 * Plain JS in a string: it runs in its own page, on the file protocol's origin.
 */
const SCRIPT = String.raw`
const canvas = document.getElementById("capture");
const ctx = canvas.getContext("2d");
const forced = document.documentElement.dataset.capture === "fallback";
let useCanvas = !forced && typeof ctx.drawElementImage === "function" && typeof canvas.requestPaint === "function";
let fallbackReason = forced ? "RIO_HTML_CAPTURE=fallback" : useCanvas ? "" : "HTML-in-canvas is not available here";
const frames = new Map();
let port;

const later = (fn) => setTimeout(fn, 0);
const withTimeout = (promise, ms, message) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))]);

// Removing a child of the capture canvas in the task of a paint crashes Chromium 156, so it waits a task.
const drop = (clipId) => {
  const frame = frames.get(clipId);
  if (!frame) return;
  frames.delete(clipId);
  later(() => frame.iframe.remove());
};

const load = (req, width, height) => {
  const key = req.page + "|" + req.scripts;
  const existing = frames.get(req.clipId);
  if (existing && existing.key === key) return existing;
  if (existing) drop(req.clipId);
  const iframe = document.createElement("iframe");
  iframe.style.cssText = "border:0;margin:0;padding:0;display:block;position:absolute;left:0;top:0;width:" + width + "px;height:" + height + "px";
  if (!req.scripts) iframe.setAttribute("sandbox", "allow-same-origin");
  const loaded = new Promise((resolve) => iframe.addEventListener("load", resolve, { once: true }));
  iframe.src = req.page;
  (useCanvas ? canvas : document.getElementById("pages")).appendChild(iframe);
  const ready = withTimeout(loaded, 15000, "The page did not load in 15 s.").then(async () => {
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win) throw new Error("The page could not be opened (is it on another origin?).");
    if (req.scripts && win.gsap && typeof win.gsap.config === "function") win.gsap.config({ force3D: false });
    // Fonts and pictures settle only while the page renders, so this does not wait forever.
    await withTimeout(
      Promise.all([
        doc.fonts ? doc.fonts.ready : null,
        ...Array.from(doc.images, (img) => img.decode().catch(() => undefined)),
      ]),
      5000,
      "fonts",
    ).catch(() => undefined);
  });
  const frame = { iframe, key, ready };
  frames.set(req.clipId, frame);
  return frame;
};

const setState = (frame, req) => {
  const doc = frame.iframe.contentDocument;
  const win = frame.iframe.contentWindow;
  const root = doc.documentElement;
  for (const [name, value] of Object.entries(req.params)) {
    if (value === null || value === undefined || typeof value === "object") continue;
    root.style.setProperty("--" + name, typeof value === "boolean" ? (value ? "1" : "0") : String(value));
  }
  root.style.setProperty("--rio-time", String(req.time));
  root.style.setProperty("--rio-progress", String(req.progress));
  for (const el of doc.querySelectorAll("[data-rio-text]")) {
    const value = req.params[el.getAttribute("data-rio-text")];
    if (value !== undefined && el.textContent !== String(value)) el.textContent = String(value);
  }
  if (req.scripts) {
    const state = { params: req.params, time: req.time, progress: req.progress };
    win.__rio = state;
    const timelines = win.__timelines;
    if (timelines && typeof timelines === "object") {
      for (const tl of Object.values(timelines)) {
        if (!tl || typeof tl.seek !== "function") continue;
        if (typeof tl.pause === "function") tl.pause();
        tl.seek(req.time, false);
      }
    }
    win.dispatchEvent(new win.CustomEvent("rio:frame", { detail: state }));
  }
  for (const animation of doc.getAnimations()) {
    // A transition started by a changed variable would run on the clock: jump to its end.
    if (animation.transitionProperty !== undefined) animation.finish();
    else {
      animation.pause();
      animation.currentTime = req.time * 1000;
    }
  }
};

const paint = () =>
  withTimeout(
    new Promise((resolve) => {
      canvas.addEventListener("paint", resolve, { once: true });
      canvas.requestPaint();
    }),
    2000,
    "Chromium did not paint the HTML clips.",
  ).catch((error) => {
    error.noPaint = true;
    throw error;
  });

const captureWithCanvas = async (requests) => {
  await paint();
  const out = [];
  for (const req of requests) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawElementImage(frames.get(req.clipId).iframe, 0, 0);
    out.push(await createImageBitmap(canvas, { premultiplyAlpha: "premultiply" }));
  }
  // The host's one visible pixel is this canvas's corner: keep it transparent.
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  return out;
};

// ── The fallback: the page's DOM with computed styles, as an SVG foreignObject ──
const dataUrls = new Map();
const toDataUrl = (url) => {
  if (url.startsWith("data:")) return Promise.resolve(url);
  let pending = dataUrls.get(url);
  if (!pending) {
    pending = fetch(url)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.statusText))))
      .then((blob) => new Promise((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.readAsDataURL(blob);
      }))
      .catch(() => url);
    dataUrls.set(url, pending);
  }
  return pending;
};

const URL_IN_CSS = /url\(\s*(['"]?)([^'")]+)\1\s*\)/g;
const inlineUrls = async (css, base) => {
  const found = [...css.matchAll(URL_IN_CSS)];
  if (!found.length) return css;
  const urls = await Promise.all(found.map((m) => toDataUrl(new URL(m[2], base).href)));
  let i = 0;
  return css.replace(URL_IN_CSS, () => 'url("' + urls[i++] + '")');
};

const serialize = async (frame, width, height) => {
  const doc = frame.iframe.contentDocument;
  const win = frame.iframe.contentWindow;
  const base = doc.baseURI;
  const clone = doc.documentElement.cloneNode(true);
  const from = [doc.documentElement, ...doc.documentElement.querySelectorAll("*")];
  const to = [clone, ...clone.querySelectorAll("*")];
  const removed = [];
  for (let i = 0; i < from.length; i++) {
    const a = from[i];
    const b = to[i];
    const tag = a.tagName;
    if (tag === "SCRIPT" || tag === "LINK" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE") {
      removed.push(b);
      continue;
    }
    const cs = win.getComputedStyle(a);
    let css = "";
    for (let j = 0; j < cs.length; j++) css += cs[j] + ":" + cs.getPropertyValue(cs[j]) + ";";
    b.setAttribute("style", (await inlineUrls(css, base)) + "animation:none;transition:none;");
    if (tag === "IMG" && a.currentSrc) b.setAttribute("src", await toDataUrl(a.currentSrc));
    if (tag === "CANVAS") {
      try {
        const img = doc.createElement("img");
        img.setAttribute("src", a.toDataURL());
        img.setAttribute("style", b.getAttribute("style"));
        b.replaceWith(img);
      } catch {}
    }
    if (tag === "INPUT") b.setAttribute("value", a.value);
  }
  for (const node of removed) node.remove();
  let sheets = "";
  for (const sheet of doc.styleSheets) {
    try {
      for (const rule of sheet.cssRules) sheets += rule.cssText + "\n";
    } catch {}
  }
  const head = clone.querySelector("head") || clone;
  const style = doc.createElement("style");
  style.textContent = await inlineUrls(sheets, base);
  head.prepend(style);
  const xml = new XMLSerializer().serializeToString(clone);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '"><foreignObject x="0" y="0" width="100%" height="100%">' + xml + "</foreignObject></svg>";
  const img = new Image(width, height);
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  const out = new OffscreenCanvas(width, height);
  out.getContext("2d").drawImage(img, 0, 0, width, height);
  return createImageBitmap(out, { premultiplyAlpha: "premultiply" });
};

const captureWithFallback = (requests, width, height) =>
  Promise.all(requests.map((req) => serialize(frames.get(req.clipId), width, height)));

const onFrame = async ({ id, width, height, requests, live }) => {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const pictures = [];
  const ready = [];
  for (const req of requests) {
    const frame = load(req, width, height);
    try {
      await frame.ready;
      setState(frame, req);
      ready.push(req);
    } catch (error) {
      pictures.push({ clipId: req.clipId, error: String(error && error.message ? error.message : error) });
      drop(req.clipId);
    }
  }
  if (ready.length) {
    let bitmaps;
    if (useCanvas) {
      try {
        bitmaps = await captureWithCanvas(ready);
      } catch (error) {
        // No paint (a hidden window) is passing: only this frame uses the fallback.
        if (!error || !error.noPaint) {
          useCanvas = false;
          fallbackReason = "HTML-in-canvas failed: " + (error && error.message ? error.message : error);
          console.warn("Rio: " + fallbackReason + "; drawing HTML clips with the fallback from now on.");
        }
      }
    }
    if (!bitmaps) {
      try {
        bitmaps = await captureWithFallback(ready, width, height);
      } catch (error) {
        for (const req of ready) pictures.push({ clipId: req.clipId, error: "The fallback could not draw it: " + (error && error.message ? error.message : error) });
      }
    }
    if (bitmaps) ready.forEach((req, i) => pictures.push({ clipId: req.clipId, bitmap: bitmaps[i] }));
  }
  const capture = useCanvas ? "canvas" : "fallback";
  port.postMessage({ type: "frame", id, pictures, capture, fallbackReason }, pictures.filter((p) => p.bitmap).map((p) => p.bitmap));
  const keep = new Set(live);
  for (const clipId of [...frames.keys()]) if (!keep.has(clipId)) drop(clipId);
};

addEventListener("message", (event) => {
  if (!event.data || event.data.type !== "rio-html-connect" || port) return;
  port = event.ports[0];
  let queue = Promise.resolve();
  port.onmessage = (message) => {
    const data = message.data;
    if (data.type === "frame")
      queue = queue.then(() => onFrame(data)).catch((error) => {
        console.error(error);
        const message = "The HTML clip host failed: " + (error && error.message ? error.message : error);
        port.postMessage({ type: "frame", id: data.id, pictures: data.requests.map((req) => ({ clipId: req.clipId, error: message })), capture: useCanvas ? "canvas" : "fallback", fallbackReason });
      });
    if (data.type === "dispose") for (const clipId of [...frames.keys()]) drop(clipId);
  };
  port.postMessage({ type: "ready", capture: useCanvas ? "canvas" : "fallback", fallbackReason });
});
`;

/** The host page, served by the app at {@link HTML_HOST_PATH}. */
export const htmlHostPage = (mode: HtmlCaptureMode = "auto"): string =>
  `<!doctype html>
<html data-capture="${mode}"><head><meta charset="utf-8"><title>Rio HTML clips</title>
<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}canvas{display:block}#pages{position:absolute;left:1px;top:1px}</style>
</head><body>
<canvas id="capture" width="1920" height="1080" layoutsubtree></canvas>
<div id="pages"></div>
<script>${SCRIPT}</script>
</body></html>`;
