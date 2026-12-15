/**
 * Reads a theme length token (e.g. `--code-font-size`) as pixels, for code
 * that can't use CSS — canvas renderers like Monaco or xterm. Accepts px and
 * rem values; returns `fallback` when the token is missing.
 */
export const readCssPixels = (name: string, fallback: number): number => {
  if (typeof document === "undefined") return fallback;
  const root = document.documentElement;
  const value = getComputedStyle(root).getPropertyValue(name).trim();
  const number = Number.parseFloat(value);
  if (Number.isNaN(number)) return fallback;
  if (value.endsWith("rem")) {
    return number * Number.parseFloat(getComputedStyle(root).fontSize);
  }
  return number;
};
