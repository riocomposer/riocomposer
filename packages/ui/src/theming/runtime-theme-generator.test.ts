import { describe, expect, it } from "vitest";
import { generateThemeCSS } from "./runtime-theme-generator";
import type { RiocomposerTheme } from "./theme";
import { dark } from "./themes/dark";
import { dracula } from "./themes/dracula";
import { light } from "./themes/light";
import { terminal } from "./themes/terminal";

const base = dark.colors;

describe("generateThemeCSS", () => {
  it("emits the status colours a theme defines", () => {
    const css = generateThemeCSS(dark);
    expect(css).toContain(`--info: ${dark.colors.info};`);
    expect(css).toContain(`--highlight: ${dark.colors.highlight};`);
    expect(css).not.toContain("--info: var(--chart1)");
  });

  it("falls back to the chart colours for themes that predate them, so extension themes keep working", () => {
    const old: RiocomposerTheme = {
      id: "old",
      name: "Old",
      type: "dark",
      colors: {
        ...base,
        info: undefined,
        success: undefined,
        warning: undefined,
        highlight: undefined,
      },
    };
    const css = generateThemeCSS(old);
    expect(css).toContain("--info: var(--chart1);");
    expect(css).toContain("--success: var(--chart2);");
    expect(css).toContain("--warning: var(--chart4);");
    expect(css).toContain("--highlight: var(--chart3);");
    expect(css).not.toContain("undefined");
  });

  it("gives every built-in theme the status colours it needs", () => {
    for (const theme of [dark, light, dracula, terminal]) {
      const css = generateThemeCSS(theme);
      for (const name of ["info", "success", "warning", "highlight"]) {
        expect(css, `${theme.id} ${name}`).toContain(`--${name}:`);
      }
    }
  });
});
