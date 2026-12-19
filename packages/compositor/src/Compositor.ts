import type { Frame, ImageLike, ModuleDefinition } from "@riocomposer/timeline";
import type { HtmlCapture, HtmlCaptureRequest } from "./HtmlHost";
import {
  type FramePlan,
  type ModuleLookup,
  type PlannedLayer,
  planAssets,
  planFrame,
  type Transform,
} from "./plan";
import { hexToRgba, moduleFragment, uniformName } from "./shaderSource";

export type AssetLoader = (src: string) => Promise<ImageBitmap | undefined>;

export type CompositorOptions = {
  width: number;
  height: number;
  /** Background of the video, behind every track. Default black. */
  background?: [number, number, number];
};

export type RenderStats = {
  /** Layers in the frame, those inside placed compositions included. */
  layers: number;
  /** Layers whose picture was drawn this frame (the rest came from the cache). */
  drawn: number;
  /** Modules no clip could be drawn with. */
  missing: string[];
  /** Pictures that did not load, so their clips draw nothing. */
  missingAssets: string[];
  /** HTML layers in the frame. */
  html: number;
  /** HTML clips that could not be drawn, and why. */
  htmlErrors: string[];
  ms: number;
};

type Target = { tex: WebGLTexture; fb: WebGLFramebuffer };
type Cached = {
  key: string;
  target: Target;
  width: number;
  height: number;
  lastUsed: number;
};

const VERT_FULL = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const VERT_QUAD = `#version 300 es
in vec2 aPos;
in vec2 aUv;
out vec2 vUv;
void main() { vUv = aUv; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG_PLACE = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D u0;
uniform float uOpacity;
out vec4 o;
void main() { o = texture(u0, vUv) * uOpacity; }`;

/** Shader modules get `uv` with (0, 0) at the top-left, whatever they draw into. */

/**
 * Draws evaluated frames with WebGL2. Each layer is drawn by its module into
 * a texture (kept while its plan key stays the same), run through its
 * effects, then placed with its transform; transitions blend two placed
 * layers with a shader. The viewport and every export use this same class.
 */
export class Compositor {
  readonly width: number;
  readonly height: number;
  private readonly gl: WebGL2RenderingContext;
  private readonly scratch: OffscreenCanvas;
  private readonly scratchCtx: OffscreenCanvasRenderingContext2D;
  private readonly programs = new Map<string, WebGLProgram>();
  private readonly cache = new Map<string, Cached>();
  /** Set by dispose: a render still loading must not draw with released GPU objects. */
  private disposed = false;
  private readonly images = new Map<string, ImageBitmap | null>();
  private readonly pending = new Map<string, Promise<void>>();
  private readonly pool: Target[] = [];
  private readonly frameTargets: Target[] = [];
  private readonly quad: WebGLBuffer;
  private readonly quadVao: WebGLVertexArrayObject;
  private readonly emptyVao: WebGLVertexArrayObject;
  private lookup: ModuleLookup = () => undefined;
  private loader: AssetLoader = async () => undefined;
  private html: HtmlCapture | undefined;
  private readonly htmlPictures = new Map<string, ImageBitmap>();
  private frameCount = 0;
  private drawnCount = 0;
  private background: [number, number, number];

  constructor(
    readonly canvas: HTMLCanvasElement | OffscreenCanvas,
    options: CompositorOptions,
  ) {
    this.width = options.width;
    this.height = options.height;
    this.background = options.background ?? [0, 0, 0];
    canvas.width = this.width;
    canvas.height = this.height;
    const gl = canvas.getContext("webgl2", {
      premultipliedAlpha: true,
      preserveDrawingBuffer: true,
      antialias: true,
      alpha: false,
    }) as WebGL2RenderingContext | null;
    if (!gl)
      throw new Error(
        "WebGL2 is not available, so Rio cannot draw frames here.",
      );
    this.gl = gl;
    this.scratch = new OffscreenCanvas(this.width, this.height);
    const ctx = this.scratch.getContext("2d", { willReadFrequently: false });
    if (!ctx) throw new Error("Canvas 2D is not available.");
    this.scratchCtx = ctx;
    this.quad = gl.createBuffer() as WebGLBuffer;
    this.quadVao = gl.createVertexArray() as WebGLVertexArrayObject;
    this.emptyVao = gl.createVertexArray() as WebGLVertexArrayObject;
    const place = this.program("place", VERT_QUAD, FRAG_PLACE);
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    const aPos = gl.getAttribLocation(place, "aPos");
    const aUv = gl.getAttribLocation(place, "aUv");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aUv);
    gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  setModules(lookup: ModuleLookup): void {
    this.lookup = lookup;
    this.clearCache();
  }

  setAssets(loader: AssetLoader): void {
    this.loader = loader;
    this.images.clear();
    this.clearCache();
  }

  /** What draws HTML clips; without one they draw nothing. The caller owns it. */
  setHtml(html: HtmlCapture | undefined): void {
    this.html = html;
    this.clearCache();
  }

  setBackground(color: [number, number, number]): void {
    this.background = color;
  }

  /** Forgets every cached layer picture, e.g. when a module's code changed. */
  clearCache(): void {
    for (const entry of this.cache.values()) this.release(entry.target);
    this.cache.clear();
  }

  /** Loads what a frame needs, then draws it on the canvas. */
  async render(frame: Frame): Promise<RenderStats> {
    const started = performance.now();
    let plan = planFrame(frame.layers, this.lookup, (src) =>
      this.images.has(src),
    );
    const needed = planAssets(plan).filter((src) => !this.images.has(src));
    if (needed.length) {
      await Promise.all(needed.map((src) => this.load(src)));
      plan = planFrame(frame.layers, this.lookup, (src) =>
        this.images.has(src),
      );
    }
    const { errors: htmlErrors, count: html } = await this.captureHtml(plan);
    const drawn = this.disposed ? 0 : this.draw(plan);
    for (const bitmap of this.htmlPictures.values()) bitmap.close();
    this.htmlPictures.clear();
    const count = (layers: PlannedLayer[]): number =>
      layers.reduce((n, l) => n + 1 + count(l.children ?? []), 0);
    return {
      layers: count(plan.layers),
      drawn,
      missing: plan.missing,
      html,
      htmlErrors,
      missingAssets: planAssets(plan).filter(
        (src) => this.images.get(src) === null,
      ),
      ms: performance.now() - started,
    };
  }

  dispose(): void {
    this.disposed = true;
    this.clearCache();
    const gl = this.gl;
    for (const t of this.pool) {
      gl.deleteTexture(t.tex);
      gl.deleteFramebuffer(t.fb);
    }
    for (const p of this.programs.values()) gl.deleteProgram(p);
    gl.deleteBuffer(this.quad);
  }

  /** Gets new pictures for the HTML layers whose picture is not cached. */
  private async captureHtml(
    plan: FramePlan,
  ): Promise<{ errors: string[]; count: number }> {
    const live: PlannedLayer[] = [];
    const visit = (layer: PlannedLayer) => {
      if (layer.def.html) live.push(layer);
      if (layer.transition) visit(layer.transition.from);
      // A composition whose picture is cached draws none of its pages.
      if (layer.children && this.cache.get(layer.clipId)?.key !== layer.key)
        layer.children.forEach(visit);
    };
    plan.layers.forEach(visit);
    const count = live.length;
    const stale = live.filter(
      (layer) => this.cache.get(layer.clipId)?.key !== layer.key,
    );
    if (!stale.length) return { errors: [], count };
    const name = (l: PlannedLayer) => `Clip "${l.clipId}" (${l.module})`;
    if (!this.html)
      return {
        errors: stale.map(
          (l) => `${name(l)}: HTML clips cannot be drawn here.`,
        ),
        count,
      };
    const requests: HtmlCaptureRequest[] = stale.map((l) => ({
      clipId: l.clipId,
      page: l.def.html?.page ?? "",
      scripts: l.def.html?.scripts ?? false,
      params: l.params,
      time: l.time,
      progress: l.progress,
    }));
    let pictures: Map<string, ImageBitmap | string>;
    try {
      pictures = await this.html.capture(
        this.width,
        this.height,
        requests,
        live.map((l) => l.clipId),
      );
    } catch (error) {
      return {
        errors: stale.map((l) => `${name(l)}: ${(error as Error).message}`),
        count,
      };
    }
    const errors: string[] = [];
    for (const layer of stale) {
      const picture = pictures.get(layer.clipId);
      if (picture instanceof ImageBitmap)
        this.htmlPictures.set(layer.clipId, picture);
      else errors.push(`${name(layer)}: ${picture ?? "No picture."}`);
    }
    return { errors, count };
  }

  private load(src: string): Promise<void> {
    let pending = this.pending.get(src);
    if (!pending) {
      pending = this.loader(src).then(
        (bitmap) => void this.images.set(src, bitmap ?? null),
        () => void this.images.set(src, null),
      );
      this.pending.set(src, pending);
      void pending.finally(() => this.pending.delete(src));
    }
    return pending;
  }

  private draw(plan: FramePlan): number {
    this.frameCount++;
    this.drawnCount = 0;
    this.compose(plan.layers, null);
    for (const t of this.frameTargets.splice(0)) this.pool.push(t);
    for (const [id, entry] of this.cache) {
      if (this.frameCount - entry.lastUsed > 90) {
        this.release(entry.target);
        this.cache.delete(id);
      }
    }
    return this.drawnCount;
  }

  /** The layer's picture: from the cache while its key is the same, else painted. */
  private picture(layer: PlannedLayer): Cached | undefined {
    const cached = this.cache.get(layer.clipId);
    if (cached && cached.key === layer.key) {
      cached.lastUsed = this.frameCount;
      return cached;
    }
    const made = this.paint(layer);
    if (cached) this.release(cached.target);
    if (!made) {
      this.cache.delete(layer.clipId);
      return undefined;
    }
    this.drawnCount++;
    const entry: Cached = {
      key: layer.key,
      ...made,
      lastUsed: this.frameCount,
    };
    this.cache.set(layer.clipId, entry);
    return entry;
  }

  /**
   * Stacks layers into `out`: the screen (null), over the video's background,
   * or a placed composition's picture, over transparency.
   */
  private compose(layers: PlannedLayer[], out: Target | null): void {
    const gl = this.gl;
    const placed: {
      source?: Cached | Target;
      transform?: Transform;
      content?: Cached;
      /** An adjustment clip: its shader runs on everything placed before it. */
      adjust?: PlannedLayer;
    }[] = [];
    for (const layer of layers) {
      if (layer.def.kind === "effect") {
        if (layer.def.shader) placed.push({ adjust: layer });
        continue;
      }
      const pic = this.picture(layer);
      if (!layer.transition) {
        if (pic)
          placed.push({
            source: pic.target,
            transform: layer.transform,
            content: pic,
          });
        continue;
      }
      const { from } = layer.transition;
      const fromPic = this.picture(from);
      const a = this.frameTarget();
      const b = this.frameTarget();
      if (fromPic) this.place(fromPic, from.transform, a);
      if (pic) this.place(pic, layer.transform, b);
      const result = this.frameTarget();
      this.shaderPass(
        layer.transition.module,
        layer.transition.def,
        [a.tex, b.tex],
        { ...layer.transition.params },
        result,
        layer.transition.progress,
        layer.time,
      );
      placed.push({ source: result });
    }

    const whole = (target: Target) => ({
      target,
      width: this.width,
      height: this.height,
    });
    const identity = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
    const clear = () => {
      if (out) gl.clearColor(0, 0, 0, 0);
      else {
        const [r, g, b] = this.background;
        gl.clearColor(r, g, b, 1);
      }
      gl.clear(gl.COLOR_BUFFER_BIT);
    };
    // With an adjustment clip the picture is built offscreen, so the clip's
    // shader can read everything below it.
    let frame: Target | null = placed.some((p) => p.adjust)
      ? this.frameTarget()
      : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame?.fb ?? out?.fb ?? null);
    gl.viewport(0, 0, this.width, this.height);
    clear();
    const into = frame ?? out;
    for (const item of placed) {
      if (item.adjust && frame) {
        const layer = item.adjust;
        for (const pass of [layer, ...layer.effects]) {
          const next = this.frameTarget();
          this.shaderPass(
            pass.module,
            pass.def,
            [frame.tex],
            pass.params,
            next,
            layer.progress,
            layer.time,
          );
          frame = next;
        }
      } else if (item.content && item.transform)
        this.place(item.content, item.transform, frame ?? into);
      else if (item.source)
        this.place(whole(item.source as Target), identity, frame ?? into);
    }
    if (frame) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, out?.fb ?? null);
      gl.viewport(0, 0, this.width, this.height);
      if (out) gl.clearColor(0, 0, 0, 0);
      else gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.place(whole(frame), identity, out);
    }
  }

  /** The layer's picture: its module's drawing (or shader), then its effects. */
  private paint(
    layer: PlannedLayer,
  ): { target: Target; width: number; height: number } | undefined {
    const gl = this.gl;
    const { def } = layer;
    let target: Target;
    let width = this.width;
    let height = this.height;
    if (def.html) {
      const bitmap = this.htmlPictures.get(layer.clipId);
      if (!bitmap) return undefined;
      this.htmlPictures.delete(layer.clipId);
      width = Math.min(bitmap.width, this.width);
      height = Math.min(bitmap.height, this.height);
      target = this.acquire();
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        bitmap,
      );
      bitmap.close();
    } else if (def.draw) {
      const ctx = this.scratchCtx;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      ctx.save();
      let size: { width: number; height: number } | undefined;
      try {
        size = def.draw({
          ctx: ctx as never,
          width: this.width,
          height: this.height,
          params: layer.params as never,
          time: layer.time,
          progress: layer.progress,
          duration: layer.duration,
          cues: layer.cues,
          image: (src) =>
            (this.images.get(src) ?? undefined) as ImageLike | undefined,
        });
      } catch (error) {
        console.error(
          `Module "${layer.module}" failed to draw "${layer.clipId}"`,
          error,
        );
        size = undefined;
      }
      ctx.restore();
      if (!size || size.width <= 0 || size.height <= 0) return undefined;
      width = Math.min(Math.ceil(size.width), this.width);
      height = Math.min(Math.ceil(size.height), this.height);
      target = this.acquire();
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        this.scratch,
      );
    } else if (layer.children) {
      target = this.acquire();
      this.compose(layer.children, target);
    } else if (def.shader) {
      target = this.acquire();
      this.shaderPass(
        layer.module,
        def,
        [],
        layer.params,
        target,
        layer.progress,
        layer.time,
      );
    } else {
      return undefined;
    }
    for (const effect of layer.effects) {
      const next = this.acquire();
      this.shaderPass(
        effect.module,
        effect.def,
        [target.tex],
        effect.params,
        next,
        layer.progress,
        layer.time,
      );
      this.release(target);
      target = next;
    }
    return { target, width, height };
  }

  /** Draws a picture into `target` (or the screen) with a transform: moved, then scaled and rotated around its centre. */
  private place(
    pic: { target: Target; width: number; height: number },
    t: Transform,
    target: Target | null,
  ): void {
    if (t.opacity <= 0) return;
    const gl = this.gl;
    const W = this.width;
    const H = this.height;
    const cx = pic.width / 2;
    const cy = pic.height / 2;
    const rad = (t.rotation * Math.PI) / 180;
    const cos = Math.cos(rad) * t.scale;
    const sin = Math.sin(rad) * t.scale;
    const corner = (px: number, py: number) => {
      const dx = px - cx;
      const dy = py - cy;
      const x = t.x + cx + dx * cos - dy * sin;
      const y = t.y + cy + dx * sin + dy * cos;
      return [(x / W) * 2 - 1, target ? (y / H) * 2 - 1 : 1 - (y / H) * 2];
    };
    const u = pic.width / W;
    const v = pic.height / H;
    const [x0, y0] = corner(0, 0);
    const [x1, y1] = corner(pic.width, 0);
    const [x2, y2] = corner(0, pic.height);
    const [x3, y3] = corner(pic.width, pic.height);
    const data = new Float32Array([
      x0,
      y0,
      0,
      0,
      x1,
      y1,
      u,
      0,
      x2,
      y2,
      0,
      v,
      x1,
      y1,
      u,
      0,
      x3,
      y3,
      u,
      v,
      x2,
      y2,
      0,
      v,
    ] as number[]);
    const program = this.program("place", VERT_QUAD, FRAG_PLACE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fb ?? null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(program);
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, pic.target.tex);
    gl.uniform1i(gl.getUniformLocation(program, "u0"), 0);
    gl.uniform1f(gl.getUniformLocation(program, "uOpacity"), t.opacity);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  private shaderPass(
    id: string,
    def: ModuleDefinition,
    inputs: WebGLTexture[],
    params: Record<string, unknown>,
    target: Target,
    progress: number,
    time: number,
  ): void {
    const gl = this.gl;
    let program: WebGLProgram;
    try {
      program = this.program(
        `module:${id}:${Object.keys(params).sort().join(",")}`,
        VERT_FULL,
        moduleFragment(def.shader ?? "", params),
      );
    } catch (error) {
      console.error(`Shader of module "${id}" does not compile`, error);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(program);
    gl.bindVertexArray(this.emptyVao);
    inputs.forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(gl.getUniformLocation(program, `u${i}`), i);
    });
    gl.uniform1f(gl.getUniformLocation(program, "uProgress"), progress);
    gl.uniform1f(gl.getUniformLocation(program, "uTime"), time);
    gl.uniform2f(
      gl.getUniformLocation(program, "uResolution"),
      this.width,
      this.height,
    );
    gl.uniform1i(gl.getUniformLocation(program, "uScreen"), 0);
    for (const [name, value] of Object.entries(params)) {
      const loc = gl.getUniformLocation(program, uniformName(name));
      if (!loc) continue;
      if (typeof value === "number") gl.uniform1f(loc, value);
      else if (typeof value === "boolean") gl.uniform1f(loc, value ? 1 : 0);
      else if (typeof value === "string") {
        const rgba = hexToRgba(value);
        if (rgba) gl.uniform4f(loc, ...rgba);
      }
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }

  private program(id: string, vert: string, frag: string): WebGLProgram {
    const existing = this.programs.get(id);
    if (existing) return existing;
    const gl = this.gl;
    const program = gl.createProgram() as WebGLProgram;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ] as const) {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const log = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);
        throw new Error(log ?? "shader compile error");
      }
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "link error");
    this.programs.set(id, program);
    return program;
  }

  private acquire(): Target {
    const reused = this.pool.pop();
    if (reused) return reused;
    const gl = this.gl;
    const tex = gl.createTexture() as WebGLTexture;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.width, this.height);
    const fb = gl.createFramebuffer() as WebGLFramebuffer;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      tex,
      0,
    );
    return { tex, fb };
  }

  private frameTarget(): Target {
    const t = this.acquire();
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.frameTargets.push(t);
    return t;
  }

  private release(target: Target): void {
    this.pool.push(target);
  }
}
