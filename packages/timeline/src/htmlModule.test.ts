import { describe, expect, it } from "vitest";
import {
  htmlHasScripts,
  htmlModuleWarnings,
  parseHtmlModule,
} from "./htmlModule";

const TITLE_CARD = `<!doctype html>
<script type="application/json" id="rio-module">
{ "title": "Title card", "params": { "heading": { "type": "string", "default": "Hi" }, "lift": { "type": "number", "default": 0 } } }
</script>
<style>.card { transform: translateY(calc(var(--lift) * -1px)); }</style>
<div class="card"><h1 data-rio-text="heading"></h1></div>`;

describe("parseHtmlModule", () => {
  it("reads the title and params, and adds the transform params", () => {
    const { definition, problems, hasScripts } = parseHtmlModule(
      "title-card",
      TITLE_CARD,
      "url",
      true,
    );
    expect(problems).toEqual([]);
    expect(hasScripts).toBe(false);
    expect(definition.title).toBe("Title card");
    expect(definition.kind).toBe("visual");
    expect(definition.html).toEqual({ page: "url", scripts: true });
    expect(definition.dynamic).toBe(false);
    expect(definition.params.parse({})).toEqual({
      heading: "Hi",
      lift: 0,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
    });
  });

  it("takes a HyperFrames page as it is: no block, title from <title>, dynamic for its scripts", () => {
    const page = `<html><head><title>Moving square</title><script src="gsap.min.js"></script></head>
      <body><script>window.__timelines = { main: gsap.timeline({ paused: true }) };</script></body></html>`;
    const { definition, problems, hasScripts } = parseHtmlModule(
      "square",
      page,
      "url",
      false,
    );
    expect(problems).toEqual([]);
    expect(hasScripts).toBe(true);
    expect(definition.title).toBe("Moving square");
    expect(definition.dynamic).toBe(true);
  });

  it("is dynamic with CSS animations, unless it says otherwise", () => {
    const animated = "<style>@keyframes a { to { left: 10px } }</style>";
    expect(parseHtmlModule("a", animated, "", true).definition.dynamic).toBe(
      true,
    );
    const still = `<script type="application/json" id="rio-module">{ "dynamic": false }</script><script>1</script>`;
    expect(parseHtmlModule("b", still, "", true).definition.dynamic).toBe(
      false,
    );
  });

  it("reports a broken block and still gives a module", () => {
    const { definition, problems } = parseHtmlModule(
      "broken",
      `<script type="application/json" id="rio-module">{ nope </script>`,
      "",
      true,
    );
    expect(problems[0]).toMatch(/not valid JSON/);
    expect(definition.title).toBe("broken");
  });

  it("refuses params Rio applies itself and names CSS cannot use", () => {
    const { definition, problems } = parseHtmlModule(
      "m",
      `<script type="application/json" id="rio-module">{ "params": { "x": { "type": "number" }, "my title": { "type": "string" }, "ok": { "type": "number", "default": 2 } } }</script>`,
      "",
      true,
    );
    expect(problems).toHaveLength(2);
    expect(definition.params.parse({}).ok).toBe(2);
  });
});

describe("htmlHasScripts", () => {
  it("does not count data blocks", () => {
    expect(
      htmlHasScripts(
        `<script type="application/json" id="rio-module">{}</script><script type="application/ld+json">{}</script>`,
      ),
    ).toBe(false);
    expect(htmlHasScripts(`<script type="module">1</script>`)).toBe(true);
  });
});

describe("htmlModuleWarnings", () => {
  it("warns about 3D transforms and network URLs", () => {
    const warnings = htmlModuleWarnings(
      `<style>.a { transform: translate3d(0,0,0); background: url("https://x.test/a.png") }</style><script src="https://cdn.test/gsap.js"></script>`,
    );
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/translate3d/);
    expect(warnings[1]).toMatch(
      /https:\/\/x.test\/a.png, https:\/\/cdn.test\/gsap.js/,
    );
  });

  it("is quiet for a plain page", () => {
    expect(htmlModuleWarnings(TITLE_CARD)).toEqual([]);
  });
});
