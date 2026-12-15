import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown, type MarkdownProps } from "./Markdown";

const render = (text: string, props: Partial<MarkdownProps> = {}) =>
  renderToStaticMarkup(createElement(Markdown, { text, ...props }));

describe("Markdown", () => {
  it("renders the structure the file viewer always rendered, with the same classes", () => {
    const html = render(
      "# Title\n\n## Sub\n\n### Third\n\nA paragraph with `code` and **bold** and _italic_ and ~~gone~~.\n\n> quoted\n\n---",
    );
    expect(html).toContain(
      '<h1 class="mt-4 mb-2 font-semibold text-lg">Title</h1>',
    );
    expect(html).toContain(
      '<h2 class="mt-4 mb-2 font-semibold text-base">Sub</h2>',
    );
    expect(html).toContain('<h3 class="mt-3 mb-1 font-semibold">Third</h3>');
    expect(html).toContain(
      '<p class="my-2 leading-relaxed first:mt-0 last:mb-0">',
    );
    expect(html).toContain(
      '<code class="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">code</code>',
    );
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>italic</em>");
    expect(html).toContain("<s>gone</s>");
    expect(html).toContain(
      '<blockquote class="my-2 border-l-2 pl-3 text-muted-foreground">',
    );
    expect(html).toContain("<hr/>");
    expect(html.startsWith('<div class="selectable text-sm">')).toBe(true);
  });

  it("renders nested bullet and numbered lists", () => {
    const html = render("- a\n  1. b\n  2. c\n- d");
    expect(html).toContain('<ul class="my-2 list-disc space-y-1 pl-5">');
    expect(html).toContain('<ol class="my-2 list-decimal space-y-1 pl-5">');
    expect(html).toMatch(
      /<li>a<ol[^>]*><li>b<\/li><li>c<\/li><\/ol><\/li><li>d<\/li>/,
    );
  });

  it("keeps GitHub task lists as checkboxes", () => {
    const html = render("- [x] done\n- [ ] todo\n- plain");
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toContain("<span>done</span>");
    expect(html).toContain("<li>plain</li>");
    expect(html).not.toContain("[x]");
  });

  it("renders tables with the same cell styling, in a scrolling wrapper", () => {
    const html = render("| a | b |\n| - | - |\n| 1 | x\\|y |");
    expect(html).toContain(
      '<div class="my-2 overflow-x-auto"><table class="w-full border-collapse text-xs">',
    );
    expect(html).toContain(
      '<th class="border px-2 py-1 text-left font-medium">a</th>',
    );
    expect(html).toContain('<td class="border px-2 py-1">x|y</td>');
  });

  it("links bare URLs, but not inside links or code", () => {
    const html = render(
      "see https://example.com/x, and [named](https://a.test) and `https://code.test` and <https://b.test>.",
    );
    expect(html).toContain(
      '<a class="text-info underline underline-offset-2" href="https://example.com/x" target="_blank" rel="noreferrer">https://example.com/x</a>,',
    );
    expect(html).toContain(
      'href="https://a.test" target="_blank" rel="noreferrer">named</a>',
    );
    expect(html).toContain("https://code.test</code>");
    expect(html).not.toMatch(/href="https:\/\/code\.test"/);
    expect(html).toContain('href="https://b.test"');
    expect(html.match(/<a /g)).toHaveLength(3);
  });

  it("strips unsafe URLs by default and lets a caller rewrite them", () => {
    for (const unsafe of [
      "[bad](javascript:alert(1))",
      "[bad](JaVaScRiPt:alert(1))",
      "[bad](data:text/html;base64,AAAA)",
    ]) {
      expect(render(unsafe)).not.toContain("<a ");
    }
    expect(render("[ok](mailto:a@b.test)")).toContain('href="mailto:a@b.test"');
    expect(render("![x](javascript:alert(1))")).not.toContain("<img");
    const html = render("![pic](./a.png) and [doc](../d.md)", {
      urlTransform: (url, key) =>
        `https://files.test/${key}/${url.replace(/^\.\.?\//, "")}`,
    });
    expect(html).toContain('src="https://files.test/src/a.png"');
    expect(html).toContain('href="https://files.test/href/d.md"');
  });

  it("renders plain fenced code, and escapes raw HTML", () => {
    const html = render(
      "```python\nprint(1 < 2)\n```\n\nraw <b>html</b> and {braces}",
    );
    expect(html).toContain(
      '<pre class="my-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed"><code>print(1 &lt; 2)</code></pre>',
    );
    expect(html).toContain("raw &lt;b&gt;html&lt;/b&gt; and {braces}");
  });

  it("hands fenced blocks to a renderer registered for their language", () => {
    const html = render("```chart\na,b\n1,2\n```\n\n```other\nx\n```", {
      fences: {
        chart: ({ code }) => createElement("figure", { "data-code": code }),
      },
    });
    expect(html).toContain('<figure data-code="a,b\n1,2"></figure>');
    expect(html).toContain("<code>x</code>");
  });

  it("draws mermaid fences with the diagram component, not as code", () => {
    const html = render("```mermaid\nsequenceDiagram\n  A->>B: hi\n```");
    expect(html).not.toContain("<pre");
    expect(html).not.toContain("sequenceDiagram");
  });

  it("draws a code block as a diagram when it has no language but is plainly Mermaid", () => {
    const diagram = "sequenceDiagram\n  A->>B: {tenant_id}";
    for (const fence of [
      `\`\`\`\n${diagram}\n\`\`\``,
      `\`\`\`text\n${diagram}\n\`\`\``,
      `\`\`\`mermaid\n${diagram}\n\`\`\``,
    ]) {
      const html = render(fence);
      expect(html, fence).not.toContain("<pre");
      expect(html, fence).not.toContain("sequenceDiagram");
    }
    expect(render("```python\nsequenceDiagram = 1\n```")).toContain("<pre");
    expect(render("```\nprint('hello')\n```")).toContain("<pre");
  });

  it("lets callers teach it more formats to recognise in unlabelled blocks", () => {
    const formats = [
      {
        detect: (code: string) => code.startsWith("CSV:"),
        component: ({ code }: { code: string }) =>
          createElement("figure", { "data-csv": code }),
      },
    ];
    expect(render("```\nCSV:a,b\n```", { formats })).toContain("<figure");
    expect(render("```ruby\nCSV:a,b\n```", { formats })).toContain("<figure");
    expect(render("```ruby\nputs 1\n```", { formats })).toContain("<pre");
    expect(
      render("```\nsequenceDiagram\n  A->>B: hi\n```", { formats }),
    ).not.toContain("<pre");
  });

  it("draws a diagram even when Jira labelled the block as ruby", () => {
    const html = render(
      "- Suggestion\n  - quote\n\n    ```ruby\n    sequenceDiagram\n        autonumber\n        K->>T: POST /v1/{tenant_id}/x {sender}\n    ```\n",
    );
    expect(html).not.toContain("<pre");
    expect(html).not.toContain("sequenceDiagram");
  });

  it("finds a diagram nested inside list items", () => {
    const html = render(
      "- Suggestion\n  - quote\n\n    ```\n    sequenceDiagram\n        A->>B: {x}\n    ```\n",
    );
    expect(html).not.toContain("<pre");
    expect(html).not.toContain("sequenceDiagram");
  });

  it("treats {% %} as plain text unless tags are enabled", () => {
    expect(
      render('before {% callout type="info" %}x{% /callout %} after'),
    ).toContain("{ % callout type=&quot;info&quot; %}x{ % /callout %}");
  });

  it("supports the built-in callout and custom tags when enabled", () => {
    const html = render(
      '{% callout type="warning" title="Careful" %}\nmind the gap\n{% /callout %}\n\n{% ticket id="TESS-1" /%}',
      {
        tags: {
          ticket: {
            schema: {
              render: "Ticket",
              selfClosing: true,
              attributes: { id: { type: String } },
            },
            component: ({ id }: { id: string }) =>
              createElement("span", { "data-ticket": id }),
          },
        },
      },
    );
    expect(html).toContain("border-warning");
    expect(html).toContain("Careful");
    expect(html).toContain("mind the gap");
    expect(html).toContain('<span data-ticket="TESS-1"></span>');
  });

  it("falls back to the raw text rather than throwing on trouble", () => {
    expect(() => render("{% unknownTag %}", { tags: {} })).not.toThrow();
    expect(render("")).toContain("selectable");
  });
});
