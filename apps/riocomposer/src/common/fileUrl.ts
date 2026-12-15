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
