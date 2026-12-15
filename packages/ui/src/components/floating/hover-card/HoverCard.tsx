import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../../styling/cn";
import { type Placement, placeCard } from "./placeCard";

const OPEN_DELAY_MS = 180;
const CLOSE_DELAY_MS = 120;

export type HoverCardProps = {
  /** What the card shows. Called only while it is open, so it can load lazily. */
  content: ReactNode;
  /** Called once when the card is about to open, e.g. to start loading what it shows. */
  onOpen?: () => void;
  className?: string;
  children: ReactNode;
};

/**
 * A card that appears beside its trigger on hover or keyboard focus. The
 * pointer may move into the card (to select text or click a link) without it
 * closing; Escape closes it.
 */
export const HoverCard = ({
  content,
  onOpen,
  className,
  children,
}: HoverCardProps) => {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [open, setOpen] = useState(false);
  const [placement, setPlacement] = useState<Placement | undefined>();

  const schedule = useCallback(
    (next: boolean) => {
      clearTimeout(timer.current);
      timer.current = setTimeout(
        () => {
          if (next) onOpen?.();
          setOpen(next);
        },
        next ? OPEN_DELAY_MS : CLOSE_DELAY_MS,
      );
    },
    [onOpen],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !cardRef.current) {
      setPlacement(undefined);
      return;
    }
    const trigger = triggerRef.current.getBoundingClientRect();
    const card = cardRef.current.getBoundingClientRect();
    setPlacement(
      placeCard(
        {
          top: trigger.top,
          left: trigger.left,
          width: trigger.width,
          height: trigger.height,
        },
        { width: card.width, height: card.height },
        { width: window.innerWidth, height: window.innerHeight },
      ),
    );
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the wrapper only listens for pointer and focus events bubbling from its own (interactive) children */}
      <span
        ref={triggerRef}
        className={cn("inline", className)}
        onMouseEnter={() => schedule(true)}
        onMouseLeave={() => schedule(false)}
        onFocus={() => schedule(true)}
        onBlur={() => schedule(false)}
      >
        {children}
      </span>
      {open &&
        createPortal(
          <div
            ref={cardRef}
            role="tooltip"
            className="selectable fixed z-[60] w-80 max-w-[calc(100vw-16px)] rounded-lg border bg-popover p-3 text-popover-foreground text-xs shadow-lg"
            style={{
              top: placement?.top ?? 0,
              left: placement?.left ?? 0,
              visibility: placement ? "visible" : "hidden",
            }}
            onMouseEnter={() => schedule(true)}
            onMouseLeave={() => schedule(false)}
          >
            {content}
          </div>,
          document.body,
        )}
    </>
  );
};
