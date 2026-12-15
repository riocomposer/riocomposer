import Markdoc, { type Schema } from "@markdoc/markdoc";
import * as React from "react";
import {
  Children,
  type ComponentType,
  memo,
  type ReactNode,
  useMemo,
} from "react";
import { cn } from "../../styling/cn";
import { MermaidDiagram } from "./MermaidDiagram";
import {
  buildConfig,
  defaultUrlTransform,
  linkify,
  type MarkdownUrlTransform,
  neutraliseTags,
} from "./markdownConfig";
import { looksLikeMermaid } from "./mermaid";

type WithChildren = { children?: ReactNode };

// biome-ignore lint/suspicious/noExplicitAny: Markdoc passes each node its own attributes
type AnyComponent = ComponentType<any>;

export type MarkdownFence = ComponentType<{ code: string }>;

export type MarkdownFormat = {
  /** Tried on the code of every block whose language has no renderer of its own; the first that returns true draws it. */
  detect: (code: string) => boolean;
  component: MarkdownFence;
};

export type MarkdownTag = {
  /** The Markdoc schema: its `render` names the component, `attributes` what it accepts. */
  schema: Schema;
  // biome-ignore lint/suspicious/noExplicitAny: each tag defines its own attributes
  component: ComponentType<any>;
};

export type MarkdownProps = {
  text: string;
  /** Rewrites link and image URLs, e.g. to resolve paths relative to a file. */
  urlTransform?: MarkdownUrlTransform;
  /** Renderers for fenced code blocks by language. `mermaid` is built in. */
  fences?: Record<string, MarkdownFence>;
  /** Formats recognised by content in code blocks, whatever their label; tried before the built-in diagram one. */
  formats?: MarkdownFormat[];
  /** Custom `{% tags %}`. Passing this turns the tag syntax on: trusted content only. */
  tags?: Record<string, MarkdownTag>;
};

const BUILT_IN_FENCES: Record<string, MarkdownFence> = {
  mermaid: MermaidDiagram,
};

const BUILT_IN_FORMATS: MarkdownFormat[] = [
  { detect: looksLikeMermaid, component: MermaidDiagram },
];

const HEADINGS: Record<number, string> = {
  1: "mt-4 mb-2 font-semibold text-lg",
  2: "mt-4 mb-2 font-semibold text-base",
};

const MdHeading = ({ level, children }: WithChildren & { level: number }) => {
  const Tag = `h${Math.min(6, Math.max(1, level))}` as "h1";
  return (
    <Tag className={HEADINGS[level] ?? "mt-3 mb-1 font-semibold"}>
      {children}
    </Tag>
  );
};

const MdItem = ({ children }: WithChildren) => {
  const parts = Children.toArray(children);
  const first = parts[0];
  const task = typeof first === "string" ? /^\[([ xX])\]\s+/.exec(first) : null;
  if (typeof first === "string" && task) {
    return (
      <li className="-ml-5 flex list-none items-start gap-2">
        <input
          type="checkbox"
          checked={task[1] !== " "}
          readOnly
          disabled
          className="mt-1"
        />
        <span>
          {first.slice(task[0].length)}
          {parts.slice(1)}
        </span>
      </li>
    );
  }
  return <li>{children}</li>;
};

const MdLink = ({ href, children }: WithChildren & { href?: string }) =>
  href ? (
    <a
      className="text-info underline underline-offset-2"
      href={href}
      target="_blank"
      rel="noreferrer"
    >
      {children}
    </a>
  ) : (
    <span>{children}</span>
  );

const callout = {
  schema: {
    render: "Callout",
    children: ["paragraph", "tag", "list"],
    attributes: {
      type: {
        type: String,
        default: "info",
        matches: ["info", "success", "warning", "danger"],
      },
      title: { type: String },
    },
  } satisfies Schema,
  component: ({
    type = "info",
    title,
    children,
  }: WithChildren & { type?: string; title?: string }) => (
    <div
      className={cn(
        "my-2 rounded-md border-l-4 bg-muted/40 px-3 py-2",
        type === "info" && "border-info",
        type === "success" && "border-success",
        type === "warning" && "border-warning",
        type === "danger" && "border-destructive",
      )}
    >
      {title && <div className="mb-1 font-medium">{title}</div>}
      {children}
    </div>
  ),
} satisfies MarkdownTag;

const fenceFor = (
  fences: Record<string, MarkdownFence>,
  formats: MarkdownFormat[],
  language: string | undefined,
  code: string,
): MarkdownFence | undefined => {
  if (language && fences[language]) return fences[language];
  return formats.find((format) => format.detect(code))?.component;
};

const createComponents = (
  fences: Record<string, MarkdownFence>,
  formats: MarkdownFormat[],
  tags: Record<string, MarkdownTag>,
): Record<string, AnyComponent> => {
  const MdFence = ({
    language,
    content,
  }: {
    language?: string;
    content: string;
  }) => {
    const code = content.replace(/\n$/, "");
    const Custom = fenceFor(fences, formats, language, code);
    if (Custom) return <Custom code={code} />;
    return (
      <pre className="my-2 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    );
  };
  const components: Record<string, AnyComponent> = {
    MdDocument: ({ children }: WithChildren) => (
      <div className="selectable text-sm">{children}</div>
    ),
    MdParagraph: ({ children }: WithChildren) => (
      <p className="my-2 leading-relaxed first:mt-0 last:mb-0">{children}</p>
    ),
    MdHeading: MdHeading,
    MdUl: ({ children }: WithChildren) => (
      <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>
    ),
    MdOl: ({ children, start }: WithChildren & { start?: number }) => (
      <ol start={start} className="my-2 list-decimal space-y-1 pl-5">
        {children}
      </ol>
    ),
    MdItem: MdItem,
    MdBlockquote: ({ children }: WithChildren) => (
      <blockquote className="my-2 border-l-2 pl-3 text-muted-foreground">
        {children}
      </blockquote>
    ),
    MdFence: MdFence,
    MdCode: ({ children }: WithChildren) => (
      <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">
        {children}
      </code>
    ),
    MdLink: MdLink,
    MdImage: ({ src, alt }: { src?: string; alt?: string }) =>
      src ? (
        <img className="my-2 inline-block max-w-full" src={src} alt={alt} />
      ) : null,
    MdTable: ({ children }: WithChildren) => (
      <div className="my-2 overflow-x-auto">
        <table className="w-full border-collapse text-xs">{children}</table>
      </div>
    ),
    MdTh: ({ children }: WithChildren) => (
      <th className="border px-2 py-1 text-left font-medium">{children}</th>
    ),
    MdTd: ({ children }: WithChildren) => (
      <td className="border px-2 py-1">{children}</td>
    ),
  };
  for (const tag of Object.values({ callout, ...tags })) {
    const name = tag.schema.render;
    if (typeof name === "string") components[name] = tag.component;
  }
  return components;
};

/**
 * Markdown rendered with Markdoc, so documents can use custom tags and fenced
 * blocks can have their own renderers (Mermaid diagrams are built in). GitHub
 * flavoured behaviour people expect, bare links and task lists included, is kept.
 */
export const Markdown = memo(
  ({
    text,
    urlTransform = defaultUrlTransform,
    fences,
    formats,
    tags,
  }: MarkdownProps) => {
    const rendered = useMemo(() => {
      try {
        const ast = Markdoc.parse(tags ? text : neutraliseTags(text));
        linkify(ast);
        const config = buildConfig({
          urlTransform,
          tags: tags
            ? Object.fromEntries(
                Object.entries({ callout, ...tags }).map(([name, tag]) => [
                  name,
                  tag.schema,
                ]),
              )
            : undefined,
        });
        return Markdoc.renderers.react(Markdoc.transform(ast, config), React, {
          components: createComponents(
            { ...BUILT_IN_FENCES, ...fences },
            [...(formats ?? []), ...BUILT_IN_FORMATS],
            tags ?? {},
          ),
        });
      } catch {
        return <pre className="whitespace-pre-wrap text-sm">{text}</pre>;
      }
    }, [text, urlTransform, fences, formats, tags]);
    return <>{rendered}</>;
  },
);
