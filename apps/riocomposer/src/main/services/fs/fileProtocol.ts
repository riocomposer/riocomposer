import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { Readable } from "node:stream";
import { HTML_HOST_PATH, htmlHostPage } from "@riocomposer/compositor";
import { fromFileUrl, HTML_CLIP_QUERY } from "../../../common/fileUrl";

const CLIP_BOOTSTRAP =
  "<script>window.__timelines = window.__timelines || {};</script>";

/** Puts the bootstrap first in the page, after its doctype and `<head>` when it has them. */
export const withClipBootstrap = (page: string): string => {
  const head = /<head\b[^>]*>/i.exec(page);
  if (head) {
    const at = head.index + head[0].length;
    return page.slice(0, at) + CLIP_BOOTSTRAP + page.slice(at);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(page);
  const at = doctype ? doctype[0].length : 0;
  return page.slice(0, at) + CLIP_BOOTSTRAP + page.slice(at);
};

const MIME_TYPES: Record<string, string> = {
  apng: "image/apng",
  avif: "image/avif",
  bmp: "image/bmp",
  gif: "image/gif",
  ico: "image/x-icon",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  svg: "image/svg+xml",
  webp: "image/webp",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  ogv: "video/ogg",
  mkv: "video/x-matroska",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/opus",
  m4a: "audio/mp4",
  aac: "audio/aac",
  flac: "audio/flac",
  weba: "audio/webm",
  pdf: "application/pdf",
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  md: "text/markdown; charset=utf-8",
  csv: "text/csv; charset=utf-8",
  xml: "application/xml",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

export const mimeTypeOf = (path: string): string =>
  MIME_TYPES[extname(path).slice(1).toLowerCase()] ??
  "application/octet-stream";

const parseRange = (
  header: string | null,
  size: number,
): { start: number; end: number } | "invalid" | undefined => {
  const match = header?.match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return undefined;
  const [, from = "", to = ""] = match;
  if (!from && !to) return "invalid";
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  if (start > end || start >= size) return "invalid";
  return { start, end };
};

/** Serves `riocomposer-file://local/<path>` with Range support, so video can seek and large files stream. */
export const handleFileRequest = async (
  request: Request,
): Promise<Response> => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", { status: 405 });
  }
  const path = fromFileUrl(request.url);
  if (!path) return new Response("Not found", { status: 404 });
  // The page HTML clips are drawn in, on this origin so they are drawn whole (ADR 0028).
  if (path === HTML_HOST_PATH)
    return new Response(
      htmlHostPage(
        process.env.RIO_HTML_CAPTURE === "fallback" ? "fallback" : "auto",
      ),
      {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        },
      },
    );

  let size: number;
  try {
    const info = await stat(path);
    if (!info.isFile()) return new Response("Not a file", { status: 404 });
    size = info.size;
  } catch {
    return new Response("Not found", { status: 404 });
  }

  // An HTML clip page gets the host contract HyperFrames pages expect before their own scripts run.
  if (
    new URL(request.url).searchParams.has(HTML_CLIP_QUERY) &&
    /\.html?$/i.test(path)
  ) {
    const page = await readFile(path, "utf8");
    return new Response(withClipBootstrap(page), {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const headers: Record<string, string> = {
    "Content-Type": mimeTypeOf(path),
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };

  const range = parseRange(request.headers.get("Range"), size);
  if (range === "invalid") {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${size}` },
    });
  }
  const { start, end } = range ?? { start: 0, end: size - 1 };
  const length = size === 0 ? 0 : end - start + 1;
  headers["Content-Length"] = String(length);
  if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;

  const body =
    request.method === "HEAD" || length === 0
      ? null
      : (Readable.toWeb(
          createReadStream(path, { start, end }),
        ) as ReadableStream<Uint8Array>);
  return new Response(body, { status: range ? 206 : 200, headers });
};
