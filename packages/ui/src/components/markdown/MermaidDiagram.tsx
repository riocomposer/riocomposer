import { Maximize2 } from "lucide-react";
import { useEffect, useState } from "react";
import { ActivityIndicator } from "../activity-indicator/ActivityIndicator";
import { Button } from "../buttons/Button/Button";
import { Modal } from "../floating/modal/Modal";
import { DiagramViewer } from "./DiagramViewer";
import { type MermaidTheme, renderMermaid } from "./mermaid";

const luminance = (color: string): number | undefined => {
  const match = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(color);
  if (!match) return undefined;
  const [r = 0, g = 0, b = 0] = match.slice(1).map(Number);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
};

/** Dark or light, read from what the page actually looks like, so custom themes work too. */
const currentTheme = (): MermaidTheme => {
  if (typeof document === "undefined") return "dark";
  const light = luminance(getComputedStyle(document.body).backgroundColor);
  return light !== undefined && light > 0.5 ? "light" : "dark";
};

const useAppTheme = (): MermaidTheme => {
  const [theme, setTheme] = useState<MermaidTheme>(currentTheme);
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(currentTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return theme;
};

export type MermaidDiagramProps = { code: string };

/** A Mermaid diagram, drawn in the app's theme; the source is shown if it does not parse. */
export const MermaidDiagram = ({ code }: MermaidDiagramProps) => {
  const theme = useAppTheme();
  const [result, setResult] = useState<{ svg?: string; error?: string }>({});
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    let current = true;
    setResult({});
    renderMermaid(code, theme).then(
      (svg) => current && setResult({ svg }),
      (error) =>
        current &&
        setResult({
          error: error instanceof Error ? error.message : String(error),
        }),
    );
    return () => {
      current = false;
    };
  }, [code, theme]);

  if (result.error) {
    return (
      <div className="my-2 flex flex-col gap-2">
        <div className="text-destructive text-xs">
          The diagram could not be drawn: {result.error.split("\n")[0]}
        </div>
        <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">
          {code}
        </pre>
      </div>
    );
  }
  if (!result.svg) {
    return (
      <div className="my-2 flex justify-center rounded-md bg-muted p-6">
        <ActivityIndicator />
      </div>
    );
  }
  return (
    <div className="group relative my-2">
      <div
        data-mermaid
        className="overflow-x-auto rounded-md bg-muted p-3 [&_svg]:mx-auto [&_svg]:h-auto [&_svg]:max-w-full"
        // Mermaid sanitises its SVG itself (securityLevel "strict").
        // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG comes from Mermaid's sanitising renderer
        dangerouslySetInnerHTML={{ __html: result.svg }}
      />
      <Button
        aria-label="Expand diagram"
        title="Expand"
        className="absolute top-2 right-2 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100"
        onClick={() => setExpanded(true)}
      >
        <Maximize2 />
      </Button>
      <Modal
        open={expanded}
        onClose={() => setExpanded(false)}
        size="full"
        content={
          <DiagramViewer svg={result.svg} onClose={() => setExpanded(false)} />
        }
      />
    </div>
  );
};
