import Markdoc, { type Config, type Node, type Schema } from "@markdoc/markdoc";

export type MarkdownUrlTransform = (url: string, key: "href" | "src") => string;

const SAFE_PROTOCOL = /^(https?|ircs?|mailto|xmpp)$/i;

/** Relative URLs and the usual safe protocols pass; `javascript:` and the like become empty. */
export const defaultUrlTransform = (url: string): string => {
  const colon = url.indexOf(":");
  const question = url.indexOf("?");
  const hash = url.indexOf("#");
  const slash = url.indexOf("/");
  if (
    colon === -1 ||
    (slash !== -1 && colon > slash) ||
    (question !== -1 && colon > question) ||
    (hash !== -1 && colon > hash) ||
    SAFE_PROTOCOL.test(url.slice(0, colon))
  ) {
    return url;
  }
  return "";
};

/** Markdoc reads `{% … %}` as a tag; in text that is not ours it is just text. */
export const neutraliseTags = (text: string): string =>
  text.replace(/\{%/g, "{ %");

const BARE_URL = /https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]/g;
const NOT_LINKIFIED = new Set(["link", "code", "fence", "comment"]);

/** GitHub-style: a bare `https://…` in text becomes a link, as in the file viewer before. */
export const linkify = (node: Node): void => {
  if (NOT_LINKIFIED.has(node.type)) return;
  const next: Node[] = [];
  for (const child of node.children) {
    if (child.type !== "text") {
      linkify(child);
      next.push(child);
      continue;
    }
    const text = String(child.attributes.content ?? "");
    let last = 0;
    for (const match of text.matchAll(BARE_URL)) {
      const start = match.index ?? 0;
      if (start > last) next.push(textNode(text.slice(last, start)));
      next.push(
        new Markdoc.Ast.Node("link", { href: match[0] }, [textNode(match[0])]),
      );
      last = start + match[0].length;
    }
    next.push(last === 0 ? child : textNode(text.slice(last)));
  }
  node.children = next.filter(
    (child) => child.type !== "text" || child.attributes.content !== "",
  );
};

const textNode = (content: string) =>
  new Markdoc.Ast.Node("text", { content }, []);

/** A node that renders as one of our own components, carrying its attributes along. */
const component = (
  type: keyof typeof Markdoc.nodes,
  name: string,
  extra?: (
    node: Node,
    attributes: Record<string, unknown>,
  ) => Record<string, unknown>,
): Schema => ({
  ...Markdoc.nodes[type],
  transform(node, config) {
    const attributes = node.transformAttributes(config);
    return new Markdoc.Tag(
      name,
      { ...attributes, ...extra?.(node, attributes) },
      node.transformChildren(config),
    );
  },
});

export const buildConfig = (options: {
  urlTransform: MarkdownUrlTransform;
  tags?: Record<string, Schema>;
}): Config => ({
  nodes: {
    document: component("document", "MdDocument"),
    paragraph: component("paragraph", "MdParagraph"),
    heading: component("heading", "MdHeading", (node) => ({
      level: Number(node.attributes.level) || 1,
    })),
    list: {
      ...Markdoc.nodes.list,
      transform(node, config) {
        return new Markdoc.Tag(
          node.attributes.ordered ? "MdOl" : "MdUl",
          node.attributes.ordered && node.attributes.start !== undefined
            ? { start: node.attributes.start }
            : {},
          node.transformChildren(config),
        );
      },
    },
    item: component("item", "MdItem"),
    blockquote: component("blockquote", "MdBlockquote"),
    fence: {
      ...Markdoc.nodes.fence,
      transform(node) {
        return new Markdoc.Tag(
          "MdFence",
          {
            language: node.attributes.language,
            content: String(node.attributes.content ?? ""),
          },
          [],
        );
      },
    },
    code: {
      ...Markdoc.nodes.code,
      transform(node) {
        return new Markdoc.Tag("MdCode", {}, [
          String(node.attributes.content ?? ""),
        ]);
      },
    },
    link: {
      ...Markdoc.nodes.link,
      transform(node, config) {
        const href = options.urlTransform(
          String(node.attributes.href ?? ""),
          "href",
        );
        return new Markdoc.Tag(
          "MdLink",
          { href, title: node.attributes.title },
          node.transformChildren(config),
        );
      },
    },
    image: {
      ...Markdoc.nodes.image,
      transform(node) {
        const src = options.urlTransform(
          String(node.attributes.src ?? ""),
          "src",
        );
        return new Markdoc.Tag(
          "MdImage",
          { src, alt: node.attributes.alt, title: node.attributes.title },
          [],
        );
      },
    },
    table: component("table", "MdTable"),
    th: component("th", "MdTh"),
    td: component("td", "MdTd"),
  },
  tags: options.tags,
});
