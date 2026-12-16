import { cn } from "@riocomposer/ui";

export type SashProps = {
  /** Which edge of its part it sits on. */
  edge: "left" | "right" | "top";
  /** The part's size when the drag started, and the new size wanted. */
  size: number;
  onResize: (size: number) => void;
};

/** The handle between two parts; dragging it resizes the part it belongs to. */
export const Sash = ({ edge, size, onResize }: SashProps) => {
  const vertical = edge === "top";
  return (
    <div
      className={cn(
        "absolute z-30 transition-colors hover:bg-border",
        vertical
          ? "inset-x-0 -top-1 h-1.5 cursor-row-resize"
          : "inset-y-0 w-1.5 cursor-col-resize",
        edge === "left" && "-left-1.5",
        edge === "right" && "-right-1.5",
      )}
      onPointerDown={(event) => {
        event.preventDefault();
        const start = vertical ? event.clientY : event.clientX;
        const move = (e: PointerEvent) => {
          const delta = (vertical ? e.clientY : e.clientX) - start;
          onResize(edge === "right" ? size + delta : size - delta);
        };
        const up = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
        };
        document.body.style.cursor = vertical ? "row-resize" : "col-resize";
        document.body.style.userSelect = "none";
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
    />
  );
};
