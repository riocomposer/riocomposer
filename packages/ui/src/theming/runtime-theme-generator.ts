import type { RiocomposerTheme } from "./theme";

const STYLE_ELEMENT_ID = "riocomposer-theme-variables";

/** "primaryForeground" -> "--primary-foreground" */
export const themePropertyToCSSVariable = (property: string): string =>
  `--${property
    .replace(/([A-Z])/g, "-$1")
    .toLowerCase()
    .replace(/^-/, "")}`;

/** What a theme gets for a status colour it does not define. */
export const SEMANTIC_FALLBACKS = {
  info: "chart1",
  success: "chart2",
  warning: "chart4",
  highlight: "chart3",
} as const;

export const generateThemeCSS = (theme: RiocomposerTheme): string => {
  const defined = Object.entries(theme.colors).filter(
    (entry): entry is [string, string] => typeof entry[1] === "string",
  );
  const fallbacks = Object.entries(SEMANTIC_FALLBACKS)
    .filter(([name]) => !defined.some(([property]) => property === name))
    .map(([name, chart]): [string, string] => [name, `var(--${chart})`]);
  const variables = [...defined, ...fallbacks]
    .map(
      ([property, value]) =>
        `  ${themePropertyToCSSVariable(property)}: ${value};`,
    )
    .join("\n");
  return `[data-theme="${theme.id}"] {\n  color-scheme: ${theme.type};\n${variables}\n}`;
};

export const injectThemeVariables = (themes: RiocomposerTheme[]): void => {
  let style = document.getElementById(STYLE_ELEMENT_ID);
  if (!style) {
    style = document.createElement("style");
    style.id = STYLE_ELEMENT_ID;
    document.head.appendChild(style);
  }
  style.textContent = themes.map(generateThemeCSS).join("\n\n");
};
