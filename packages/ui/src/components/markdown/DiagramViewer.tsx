import { Minus, Plus, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { Button } from "../buttons/Button/Button";

export type DiagramViewerProps = { svg: string; onClose: () => void };

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 6;

/** A diagram filling the window; 100% fits the width, and the pane scrolls when zoomed past it. */
export const DiagramViewer = ({ svg, onClose }: DiagramViewerProps) => {
  const [zoom, setZoom] = useState(1);
  const change = (next: number) =>
    setZoom(Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next)));
  return (
    <div
      className="flex h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-sm"
      data-testid="diagram-viewer"
    >
      <div className="flex items-center justify-end gap-1 border-b p-2">
        <span className="mr-2 text-muted-foreground text-xs tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          aria-label="Zoom out"
          disabled={zoom <= MIN_ZOOM}
          onClick={() => change(zoom / 1.25)}
        >
          <Minus />
        </Button>
        <Button
          aria-label="Zoom in"
          disabled={zoom >= MAX_ZOOM}
          onClick={() => change(zoom * 1.25)}
        >
          <Plus />
        </Button>
        <Button aria-label="Fit to window" onClick={() => setZoom(1)}>
          <RotateCcw />
        </Button>
        <Button aria-label="Close" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div
        className="min-h-0 flex-1 overflow-auto p-4"
        onWheel={(event) => {
          if (event.ctrlKey || event.metaKey)
            change(zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1));
        }}
      >
        <div
          className="mx-auto [&_svg]:h-auto [&_svg]:w-full [&_svg]:max-w-none"
          style={{ width: `${zoom * 100}%` }}
          // biome-ignore lint/security/noDangerouslySetInnerHtml: the SVG comes from Mermaid's sanitising renderer
          dangerouslySetInnerHTML={{ __html: svg }}
        />
      </div>
    </div>
  );
};
