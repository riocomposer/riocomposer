import { monaco } from "./monaco";
import { buildTokenRules } from "./monacoTokenRules";

/**
 * Builds a Monaco theme from the active Riocomposer theme's CSS variables and
 * rebuilds it whenever the theme changes, so the editor always matches the
 * app.
 */
export const RIOCOMPOSER_MONACO_THEME = "riocomposer";

const TOKENS = {
  background: "--card",
  foreground: "--card-foreground",
  popover: "--popover",
  popoverForeground: "--popover-foreground",
  accent: "--accent",
  accentForeground: "--accent-foreground",
  muted: "--muted",
  mutedForeground: "--muted-foreground",
  border: "--border",
  ring: "--ring",
  primary: "--primary",
  destructive: "--destructive",
  info: "--info",
  success: "--success",
  warning: "--warning",
  highlight: "--highlight",
} as const;

type Palette = Record<keyof typeof TOKENS, string>;

const byte = (n: number) =>
  Math.max(0, Math.min(255, Math.round(n)))
    .toString(16)
    .padStart(2, "0");

/** Lets the browser resolve each variable (oklch, color-mix, …) and reads the pixel back as hex. */
const resolvePalette = (): Palette => {
  const probe = document.createElement("div");
  probe.style.cssText =
    "position:absolute;visibility:hidden;pointer-events:none;width:1px;height:1px";
  document.body.appendChild(probe);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  try {
    const palette = {} as Palette;
    for (const [key, variable] of Object.entries(TOKENS) as [
      keyof Palette,
      string,
    ][]) {
      probe.style.backgroundColor = `var(${variable}, #808080)`;
      const computed = getComputedStyle(probe).backgroundColor;
      let hex = "#808080";
      if (context) {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = computed;
        context.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0, a = 255] = context.getImageData(
          0,
          0,
          1,
          1,
        ).data;
        hex = `#${byte(r)}${byte(g)}${byte(b)}${a < 255 ? byte(a) : ""}`;
      }
      palette[key] = hex;
    }
    return palette;
  } finally {
    probe.remove();
  }
};

const rgb = (hex: string) => hex.slice(0, 7);
const _bare = (hex: string) => hex.slice(1, 7);
const alpha = (hex: string, value: number) => `${rgb(hex)}${byte(value * 255)}`;

const isDark = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map(
    (i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255,
  );
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0) < 0.5;
};

export const applyRiocomposerMonacoTheme = () => {
  const p = resolvePalette();
  const dark = isDark(p.background);
  monaco.editor.defineTheme(RIOCOMPOSER_MONACO_THEME, {
    base: dark ? "vs-dark" : "vs",
    inherit: true,
    rules: buildTokenRules(p),
    colors: {
      "editor.background": rgb(p.background),
      "editor.foreground": rgb(p.foreground),
      "editorCursor.foreground": rgb(p.foreground),
      "editor.lineHighlightBackground": alpha(p.muted, 0.6),
      "editor.lineHighlightBorder": "#00000000",
      "editor.selectionBackground": alpha(p.ring, 0.35),
      "editor.inactiveSelectionBackground": alpha(p.ring, 0.2),
      "editor.selectionHighlightBackground": alpha(p.ring, 0.18),
      "editor.wordHighlightBackground": alpha(p.ring, 0.18),
      "editor.findMatchBackground": alpha(p.info, 0.45),
      "editor.findMatchHighlightBackground": alpha(p.info, 0.22),
      "editorLineNumber.foreground": alpha(p.mutedForeground, 0.6),
      "editorLineNumber.activeForeground": rgb(p.foreground),
      "editorIndentGuide.background1": alpha(p.border, 0.8),
      "editorIndentGuide.activeBackground1": rgb(p.mutedForeground),
      "editorWhitespace.foreground": alpha(p.mutedForeground, 0.25),
      "editorBracketMatch.background": alpha(p.ring, 0.2),
      "editorBracketMatch.border": alpha(p.ring, 0.6),
      "editorGutter.background": rgb(p.background),
      "editorWidget.background": rgb(p.popover),
      "editorWidget.foreground": rgb(p.popoverForeground),
      "editorWidget.border": rgb(p.border),
      "editorSuggestWidget.background": rgb(p.popover),
      "editorSuggestWidget.foreground": rgb(p.popoverForeground),
      "editorSuggestWidget.border": rgb(p.border),
      "editorSuggestWidget.selectedBackground": rgb(p.accent),
      "editorSuggestWidget.selectedForeground": rgb(p.accentForeground),
      "editorSuggestWidget.highlightForeground": rgb(p.highlight),
      "editorHoverWidget.background": rgb(p.popover),
      "editorHoverWidget.foreground": rgb(p.popoverForeground),
      "editorHoverWidget.border": rgb(p.border),
      "input.background": rgb(p.background),
      "input.foreground": rgb(p.foreground),
      "input.border": rgb(p.border),
      focusBorder: alpha(p.ring, 0.8),
      "list.hoverBackground": rgb(p.accent),
      "list.activeSelectionBackground": rgb(p.accent),
      "list.activeSelectionForeground": rgb(p.accentForeground),
      "minimap.background": rgb(p.background),
      "minimapSlider.background": alpha(p.mutedForeground, 0.15),
      "minimapSlider.hoverBackground": alpha(p.mutedForeground, 0.25),
      "scrollbar.shadow": "#00000000",
      "scrollbarSlider.background": alpha(p.mutedForeground, 0.25),
      "scrollbarSlider.hoverBackground": alpha(p.mutedForeground, 0.4),
      "scrollbarSlider.activeBackground": alpha(p.mutedForeground, 0.55),
      "editorOverviewRuler.border": "#00000000",
      "widget.shadow": alpha("#000000", dark ? 0.5 : 0.15),
    },
  });
  monaco.editor.setTheme(RIOCOMPOSER_MONACO_THEME);
};

let installed = false;

/** Applies the theme now and keeps it in sync with `data-theme` (set by the theme registry). */
export const installRiocomposerMonacoTheme = () => {
  applyRiocomposerMonacoTheme();
  if (installed) return;
  installed = true;
  new MutationObserver(() =>
    requestAnimationFrame(applyRiocomposerMonacoTheme),
  ).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"],
  });
};
