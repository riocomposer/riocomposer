export type MermaidApi = {
  initialize(config: Record<string, unknown>): void;
  render(id: string, text: string): Promise<{ svg: string }>;
};

export type MermaidTheme = "dark" | "light";

const DIAGRAM_TYPES =
  /^\s*(?:%%\{[\s\S]*?\}%%\s*)?(?:sequenceDiagram|flowchart|graph|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|gitGraph|mindmap|timeline|quadrantChart|requirementDiagram|C4Context|C4Container|C4Component|sankey-beta|xychart-beta|block-beta|packet-beta|architecture-beta)\b[^\n=(){}[\]]*(?:\n|$)/;

/** Authors and Jira label diagram blocks as anything (even ruby), so the first line decides, not the label. */
export const looksLikeMermaid = (code: string): boolean =>
  DIAGRAM_TYPES.test(code);

/** The real library is large, so it is only fetched when a diagram first appears. */
const defaultLoader = async (): Promise<MermaidApi> =>
  (await import("mermaid")).default as unknown as MermaidApi;

let loader: () => Promise<MermaidApi> = defaultLoader;
let configuredTheme: MermaidTheme | undefined;
let queue: Promise<unknown> = Promise.resolve();
let counter = 0;

/** For tests: swap the library, and forget what was configured. */
export const setMermaidLoader = (next?: () => Promise<MermaidApi>): void => {
  loader = next ?? defaultLoader;
  configuredTheme = undefined;
  queue = Promise.resolve();
  counter = 0;
};

const cleanUp = (id: string): void => {
  if (typeof document === "undefined") return;
  // Mermaid leaves a scratch element behind when a diagram fails to parse.
  document.getElementById(id)?.remove();
  document.getElementById(`d${id}`)?.remove();
};

/**
 * Draws one diagram as an SVG string. Renders run one at a time: Mermaid keeps
 * global state, and parallel renders can corrupt each other.
 */
export const renderMermaid = (
  code: string,
  theme: MermaidTheme,
): Promise<string> => {
  const run = queue.then(async () => {
    const mermaid = await loader();
    if (configuredTheme !== theme) {
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: "strict",
        theme: theme === "dark" ? "dark" : "default",
        fontFamily: "inherit",
      });
      configuredTheme = theme;
    }
    const id = `riocomposer-mermaid-${++counter}`;
    try {
      return (await mermaid.render(id, code)).svg;
    } finally {
      cleanUp(id);
    }
  });
  queue = run.catch(() => undefined);
  return run;
};
