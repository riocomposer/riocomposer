import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fromFileUrl, HTML_HOST_URL, toFileUrl } from "../../../common/fileUrl";
import { handleFileRequest, withClipBootstrap } from "./fileProtocol";

describe("file URLs", () => {
  it("round-trips paths with spaces, unicode and reserved characters", () => {
    const path = "/Users/me/Carta de Recomendação #1 (final)?.pdf";
    const url = toFileUrl(path, 1234.5);
    expect(url).toMatch(/^riocomposer-file:\/\/local\//);
    expect(fromFileUrl(url)).toBe(path);
  });
});

describe("handleFileRequest", () => {
  let dir: string;
  let file: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "riocomposer-file-"));
    file = join(dir, "data file.json");
    await writeFile(file, "0123456789");
  });

  afterAll(() => rm(dir, { recursive: true, force: true }));

  const get = (range?: string) =>
    handleFileRequest(
      new Request(toFileUrl(file), {
        headers: range ? { Range: range } : {},
      }),
    );

  it("serves the whole file with its MIME type", async () => {
    const response = await get();
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("application/json");
    expect(await response.text()).toBe("0123456789");
  });

  it("serves byte ranges", async () => {
    const response = await get("bytes=2-4");
    expect(response.status).toBe(206);
    expect(response.headers.get("Content-Range")).toBe("bytes 2-4/10");
    expect(await response.text()).toBe("234");
  });

  it("serves open-ended and suffix ranges", async () => {
    expect(await (await get("bytes=7-")).text()).toBe("789");
    expect(await (await get("bytes=-3")).text()).toBe("789");
    expect(await (await get("bytes=8-100")).text()).toBe("89");
  });

  it("rejects unsatisfiable ranges", async () => {
    const response = await get("bytes=20-30");
    expect(response.status).toBe(416);
    expect(response.headers.get("Content-Range")).toBe("bytes */10");
  });

  it("404s for missing files and directories", async () => {
    const missing = await handleFileRequest(
      new Request(toFileUrl(join(dir, "nope"))),
    );
    expect(missing.status).toBe(404);
    const folder = await handleFileRequest(new Request(toFileUrl(dir)));
    expect(folder.status).toBe(404);
  });
});

describe("HTML clips", () => {
  it("serves the host page at its reserved path", async () => {
    const response = await handleFileRequest(new Request(HTML_HOST_URL));
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('<canvas id="capture"');
  });

  it("puts the bootstrap before a clip page's own scripts", () => {
    expect(
      withClipBootstrap(
        "<!doctype html><html><head><script src=gsap.js></script>",
      ),
    ).toBe(
      "<!doctype html><html><head><script>window.__timelines = window.__timelines || {};</script><script src=gsap.js></script>",
    );
    expect(withClipBootstrap("<!DOCTYPE html><p>x</p>")).toMatch(
      /^<!DOCTYPE html><script>window.__timelines/,
    );
  });
});
