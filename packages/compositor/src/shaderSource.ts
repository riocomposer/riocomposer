/** A colour param as a shader's vec4, 0 to 1. */
export const hexToRgba = (
  hex: string,
): [number, number, number, number] | undefined => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex);
  if (!m?.[1]) return undefined;
  let body = m[1];
  if (body.length === 3) body = [...body].map((c) => c + c).join("");
  if (body.length === 6) body += "ff";
  const [r, g, b, a] = [0, 2, 4, 6].map(
    (i) => Number.parseInt(body.slice(i, i + 2), 16) / 255,
  ) as [number, number, number, number];
  return [r * a, g * a, b * a, a];
};

export const uniformName = (param: string) =>
  `u${param[0]?.toUpperCase()}${param.slice(1)}`;

/**
 * The uniform a param becomes: numbers and booleans a float, colours a vec4.
 * Other params (text, lists) do not reach the shader.
 */
const uniformType = (value: unknown): "float" | "vec4" | undefined => {
  if (typeof value === "number" || typeof value === "boolean") return "float";
  if (typeof value === "string" && hexToRgba(value)) return "vec4";
  return undefined;
};

/**
 * A module's fragment shader: Rio's inputs, a uniform for each param the
 * body does not declare itself, then the body. The body writes `o`.
 */
export const moduleFragment = (
  body: string,
  params: Record<string, unknown> = {},
) => {
  const declared = Object.entries(params)
    .map(([name, value]) => [uniformName(name), uniformType(value)] as const)
    .filter(
      ([uniform, type]) =>
        type && !new RegExp(`uniform\\s+\\w+\\s+${uniform}\\b`).test(body),
    )
    .map(([uniform, type]) => `uniform ${type} ${uniform};`)
    .join("\n");
  return `#version 300 es
precision highp float;
uniform sampler2D u0;
uniform sampler2D u1;
uniform float uProgress;
uniform float uTime;
uniform vec2 uResolution;
uniform bool uScreen;
${declared}
vec2 uv;
out vec4 o;
#define main rioMain
${body}
#undef main
void main() {
  uv = gl_FragCoord.xy / uResolution;
  if (uScreen) uv.y = 1.0 - uv.y;
  rioMain();
}`;
};
