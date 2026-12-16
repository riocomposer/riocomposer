import type { Ease } from "./schema";

export const ease = (kind: Ease | undefined, p: number): number => {
  switch (kind) {
    case "in":
      return p * p * p;
    case "out":
      return 1 - (1 - p) ** 3;
    case "inOut":
      return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
    case "hold":
      return 0;
    default:
      return p;
  }
};

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const parseHex = (hex: string): number[] => {
  let body = hex.slice(1);
  if (body.length === 3) body = [...body].map((c) => c + c).join("");
  if (body.length === 6) body += "ff";
  return [0, 2, 4, 6].map((i) => Number.parseInt(body.slice(i, i + 2), 16));
};

const toHex = (channels: number[]): string => {
  const [r, g, b, a] = channels.map((c) =>
    Math.round(Math.min(255, Math.max(0, c))),
  );
  const hex = [r, g, b]
    .map((c) => (c as number).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}${a === 255 ? "" : (a as number).toString(16).padStart(2, "0")}`;
};

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The value `p` of the way from `a` to `b`: numbers, `#rgb`/`#rrggbb` colours,
 * and arrays or objects of those blend; anything else switches at the end.
 */
export const interpolateValue = (
  a: unknown,
  b: unknown,
  p: number,
): unknown => {
  if (typeof a === "number" && typeof b === "number") return a + (b - a) * p;
  if (
    typeof a === "string" &&
    typeof b === "string" &&
    HEX.test(a) &&
    HEX.test(b)
  ) {
    const ca = parseHex(a);
    const cb = parseHex(b);
    return toHex(ca.map((c, i) => c + ((cb[i] as number) - c) * p));
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.map((v, i) => interpolateValue(v, b[i], p));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = Object.keys(a);
    if (keys.length === Object.keys(b).length && keys.every((k) => k in b)) {
      return Object.fromEntries(
        keys.map((k) => [k, interpolateValue(a[k], b[k], p)]),
      );
    }
  }
  return p >= 1 ? b : a;
};
