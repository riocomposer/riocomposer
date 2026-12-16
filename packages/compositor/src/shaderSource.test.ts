import { describe, expect, it } from "vitest";
import { moduleFragment } from "./shaderSource";

describe("moduleFragment", () => {
  it("declares a uniform for each number, boolean and colour param", () => {
    const source = moduleFragment("void main() { o = vec4(uAmount); }", {
      amount: 0.5,
      soft: true,
      tint: "#ff000080",
      label: "hello",
    });
    expect(source).toContain("uniform float uAmount;");
    expect(source).toContain("uniform float uSoft;");
    expect(source).toContain("uniform vec4 uTint;");
    expect(source).not.toContain("uLabel");
  });

  it("leaves a uniform the module declares itself", () => {
    const source = moduleFragment(
      "uniform float uAmount;\nvoid main() { o = vec4(uAmount); }",
      { amount: 1 },
    );
    expect(source.match(/uniform float uAmount;/g)).toHaveLength(1);
  });
});
