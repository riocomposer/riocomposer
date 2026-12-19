import { Compositor, HtmlHost } from "@riocomposer/compositor";
import type { RenderedFrame, RenderResult } from "@riocomposer/sdk/host";
import {
  BUILTIN_MODULES,
  evaluate,
  type ModuleDefinition,
  timelineDuration,
} from "@riocomposer/timeline";
import {
  CanvasSource,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  StreamTarget,
} from "mediabunny";
import {
  loadModule,
  pictureLoader,
} from "../../builtin-extensions/rio/moduleLoading";
import type { RenderProject } from "../../builtin-extensions/rio/protocol";
import {
  compositionsFrom,
  resolveProject,
} from "../../builtin-extensions/rio/resolveProject";
import { HTML_HOST_URL, toFileUrl } from "../../common/fileUrl";
import type { RenderBridge } from "../../common/render-contract";

const api = (window as unknown as { rioRender: RenderBridge }).rioRender;

/** Draws a project frame by frame with the viewport's compositor, into a video or pictures. */
const run = async (): Promise<RenderResult> => {
  const started = performance.now();
  const { project: raw, output } = await api.job();
  const project = raw as RenderProject;
  const { file, timeline } = project;
  const warnings = new Set<string>();

  const own = new Map<string, ModuleDefinition>();
  for (const module of project.modules) {
    const { id } = module;
    try {
      own.set(id, await loadModule(module));
    } catch (error) {
      warnings.add(`Module "${id}" did not load: ${(error as Error).message}`);
    }
  }

  const canvas = new OffscreenCanvas(file.width, file.height);
  const compositor = new Compositor(canvas, {
    width: file.width,
    height: file.height,
  });
  compositor.setModules((id) => own.get(id) ?? BUILTIN_MODULES[id]);
  const html = new HtmlHost({ url: HTML_HOST_URL });
  compositor.setHtml(html);
  let drewHtml = false;
  const finishHtml = () => {
    if (drewHtml && html.mode === "fallback")
      warnings.add(
        `HTML clips were drawn with the fallback (${html.fallbackReason}), which leaves out some of what a page can draw.`,
      );
    html.dispose();
  };
  compositor.setAssets(
    pictureLoader(async (path) => toFileUrl(path), project.dir, project.root),
  );
  const resolved = resolveProject(project);
  const compositions = compositionsFrom(project.compositions);

  const draw = async (time: number) => {
    const stats = await compositor.render(
      evaluate(timeline, time, { fps: file.fps, resolved, compositions }),
    );
    for (const id of stats.missing) warnings.add(`No module "${id}".`);
    for (const src of stats.missingAssets)
      warnings.add(`The picture "${src}" did not load.`);
    for (const message of stats.htmlErrors) warnings.add(message);
    if (stats.html) drewHtml = true;
  };

  if (output.kind === "frames") {
    const pictures: RenderedFrame[] = [];
    for (const time of output.times) {
      await draw(time);
      const scale = Math.min(1, (output.maxWidth ?? file.width) / file.width);
      let picture = canvas;
      if (scale < 1) {
        picture = new OffscreenCanvas(
          Math.round(file.width * scale),
          Math.round(file.height * scale),
        );
        picture
          .getContext("2d")
          ?.drawImage(canvas, 0, 0, picture.width, picture.height);
      }
      const blob = await picture.convertToBlob({ type: "image/png" });
      pictures.push({ time, png: new Uint8Array(await blob.arrayBuffer()) });
      api.progress(pictures.length / output.times.length);
    }
    compositor.dispose();
    finishHtml();
    return {
      frames: pictures.length,
      ms: performance.now() - started,
      pictures,
      warnings: [...warnings],
    };
  }

  const fps = file.fps;
  const end = output.to ?? (resolved ? timelineDuration(resolved) : 0);
  const first = Math.round(Math.max(0, output.from ?? 0) * fps);
  const count = Math.round(end * fps) - first;
  if (count <= 0)
    throw new Error("There is nothing to render: the timeline is empty.");

  const codec = (await canEncodeVideo("avc", {
    width: file.width,
    height: file.height,
  }))
    ? "avc"
    : "vp9";
  const target = new StreamTarget(
    new WritableStream({
      write: (chunk) => api.write(chunk.data.slice(), chunk.position),
    }),
    { chunked: true, chunkSize: 4 * 2 ** 20 },
  );
  const video = new Output({
    format: new Mp4OutputFormat({ fastStart: "reserve" }),
    target,
  });
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH });
  video.addVideoTrack(source, { frameRate: fps, maximumPacketCount: count });
  await video.start();
  for (let i = 0; i < count; i++) {
    await draw((first + i) / fps);
    await source.add(i / fps, 1 / fps);
    if (i % 15 === 0) api.progress(i / count);
  }
  await video.finalize();
  compositor.dispose();
  finishHtml();
  return {
    frames: count,
    ms: performance.now() - started,
    codec,
    warnings: [...warnings],
  };
};

run().then(
  (result) => api.finish({ ok: true, result }),
  (error) => api.finish({ ok: false, error: (error as Error).message }),
);
