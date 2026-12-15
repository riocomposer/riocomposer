import { describe, expect, it } from "vitest";
import { buildTokenRules, type SyntaxPalette } from "./monacoTokenRules";

const palette: SyntaxPalette = {
  foreground: "#111111",
  mutedForeground: "#222222",
  info: "#333333",
  success: "#444444",
  warning: "#555555",
  highlight: "#666666",
  destructive: "#777777",
};

const colourOf = (token: string) =>
  buildTokenRules(palette).find((rule) => rule.token === token)?.foreground;

describe("buildTokenRules", () => {
  it("colours strings, numbers, keys and keywords from the matching status colours", () => {
    expect(colourOf("string")).toBe("333333");
    expect(colourOf("string.value.json")).toBe("333333");
    expect(colourOf("number")).toBe("444444");
    expect(colourOf("string.key.json")).toBe("555555");
    expect(colourOf("keyword")).toBe("666666");
    expect(colourOf("regexp")).toBe("777777");
    expect(colourOf("comment")).toBe("222222");
  });

  it("only uses colours from the palette it was given", () => {
    const allowed = new Set(Object.values(palette).map((hex) => hex.slice(1)));
    for (const rule of buildTokenRules(palette)) {
      if (rule.foreground) expect(allowed.has(rule.foreground)).toBe(true);
    }
  });
});
