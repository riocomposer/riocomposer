import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DiagramViewer } from "./DiagramViewer";

describe("DiagramViewer", () => {
  it("shows the diagram with zoom controls that start fitted to the window", () => {
    const html = renderToStaticMarkup(
      createElement(DiagramViewer, {
        svg: '<svg data-x="1"></svg>',
        onClose: () => {},
      }),
    );
    expect(html).toContain('<svg data-x="1"></svg>');
    expect(html).toContain("100%");
    for (const label of ["Zoom in", "Zoom out", "Fit to window", "Close"]) {
      expect(html).toContain(`aria-label="${label}"`);
    }
  });
});
