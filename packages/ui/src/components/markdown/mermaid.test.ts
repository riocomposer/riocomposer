import { afterEach, describe, expect, it, vi } from "vitest";
import {
  looksLikeMermaid,
  type MermaidApi,
  renderMermaid,
  setMermaidLoader,
} from "./mermaid";

const fakeMermaid = (
  render: MermaidApi["render"] = async (id) => ({ svg: `<svg id="${id}"/>` }),
) => {
  const initialize = vi.fn();
  const api: MermaidApi = { initialize, render: vi.fn(render) };
  return { api, initialize };
};

afterEach(() => setMermaidLoader());

describe("renderMermaid", () => {
  it("returns the SVG and configures Mermaid once per theme, strictly", async () => {
    const { api, initialize } = fakeMermaid();
    setMermaidLoader(async () => api);

    expect(await renderMermaid("graph TD; A-->B", "dark")).toBe(
      '<svg id="riocomposer-mermaid-1"/>',
    );
    await renderMermaid("graph TD; B-->C", "dark");
    expect(initialize).toHaveBeenCalledTimes(1);
    expect(initialize).toHaveBeenCalledWith(
      expect.objectContaining({
        startOnLoad: false,
        securityLevel: "strict",
        theme: "dark",
      }),
    );

    await renderMermaid("graph TD; C-->D", "light");
    expect(initialize).toHaveBeenCalledTimes(2);
    expect(initialize).toHaveBeenLastCalledWith(
      expect.objectContaining({ theme: "default" }),
    );
    expect(api.render).toHaveBeenCalledWith(
      "riocomposer-mermaid-3",
      "graph TD; C-->D",
    );
  });

  it("renders one diagram at a time, in order", async () => {
    const order: string[] = [];
    let release: (() => void) | undefined;
    const { api } = fakeMermaid(async (_id, text) => {
      order.push(`start ${text}`);
      if (text === "first")
        await new Promise<void>((resolve) => (release = resolve));
      order.push(`end ${text}`);
      return { svg: text };
    });
    setMermaidLoader(async () => api);

    const first = renderMermaid("first", "dark");
    const second = renderMermaid("second", "dark");
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(order).toEqual(["start first"]);
    release?.();
    expect(await Promise.all([first, second])).toEqual(["first", "second"]);
    expect(order).toEqual([
      "start first",
      "end first",
      "start second",
      "end second",
    ]);
  });

  it("reports a diagram that does not parse and keeps working afterwards", async () => {
    const { api } = fakeMermaid(async (_id, text) => {
      if (text === "bad") throw new Error("Parse error on line 1");
      return { svg: "<svg/>" };
    });
    setMermaidLoader(async () => api);

    await expect(renderMermaid("bad", "dark")).rejects.toThrow(
      "Parse error on line 1",
    );
    expect(await renderMermaid("good", "dark")).toBe("<svg/>");
  });

  it("reports a library that cannot be loaded", async () => {
    setMermaidLoader(async () => {
      throw new Error("chunk failed to load");
    });
    await expect(renderMermaid("x", "dark")).rejects.toThrow(
      "chunk failed to load",
    );
  });
});

describe("looksLikeMermaid", () => {
  it("recognises diagram code by its first word, with or without a config header", () => {
    for (const code of [
      "sequenceDiagram\n  A->>B: hi",
      "  \nflowchart TD\n  A-->B",
      "graph LR; A-->B",
      "classDiagram\n  class A",
      "stateDiagram-v2\n  [*] --> A",
      "erDiagram\n  A ||--o{ B : has",
      "%%{init: {'theme':'dark'}}%%\nsequenceDiagram\n  A->>B: hi",
      "gantt\n  title x",
      "sequenceDiagram\n    autonumber\n    K->>K: x {a}",
    ]) {
      expect(looksLikeMermaid(code), code).toBe(true);
    }
  });

  it("does not mistake ordinary code for a diagram", () => {
    for (const code of [
      "print('graph TD')",
      "graphql query { a }",
      "pie_chart = 3",
      "def sequenceDiagram(): pass",
      "graph = Graph.new\nputs graph",
      "timeline(events)\n",
      "SELECT * FROM graph",
      "",
    ]) {
      expect(looksLikeMermaid(code), code).toBe(false);
    }
  });
});
