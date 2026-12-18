/** Streams local files to the renderer, so images, media and PDFs load by URL at any size. */
export const FILE_PROTOCOL = "riocomposer-file";

const HOST = "local";

export const toFileUrl = (path: string, version?: number): string => {
  const encoded = path
    .replace(/\\/g, "/")
    .split("/")
    .map(encodeURIComponent)
    .join("/");
  const pathname = encoded.startsWith("/") ? encoded : `/${encoded}`;
  return `${FILE_PROTOCOL}://${HOST}${pathname}${version === undefined ? "" : `?v=${Math.round(version)}`}`;
};

export const fromFileUrl = (url: string): string | undefined => {
  const parsed = new URL(url);
  if (parsed.protocol !== `${FILE_PROTOCOL}:` || parsed.hostname !== HOST) {
    return undefined;
  }
  const path = decodeURIComponent(parsed.pathname);
  return /^\/[a-zA-Z]:\//.test(path) ? path.slice(1) : path;
};

/** The page HTML clips are drawn in (ADR 0028); served by the file protocol, so clip pages are same-origin with it. */
export const HTML_HOST_URL = `${FILE_PROTOCOL}://${HOST}/__rio/html-host.html`;

/** Marks a URL as an HTML clip page, which the file protocol serves with Rio's bootstrap. */
export const HTML_CLIP_QUERY = "rio-clip";
