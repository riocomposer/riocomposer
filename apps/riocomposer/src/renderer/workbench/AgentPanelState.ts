import { Emitter } from "@riocomposer/ui";

export const AGENT_PANEL_MIN_WIDTH = 320;
export const AGENT_PANEL_DEFAULT_WIDTH = 420;
const STORAGE_KEY = "riocomposer.agentPanel";

export type AgentPanelSnapshot = {
  open: boolean;
  width: number;
  /** Counts up each time something asks for the chat input to take focus. */
  focusTick: number;
};

export type PanelStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

const browserStorage = (): PanelStorage | undefined => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

/**
 * The agent panel beside every view: whether it is open and how wide. Kept
 * outside the layout on purpose, so no view's arrangement can move or close it.
 * Remembered per window in local storage, which may be unavailable.
 */
export class AgentPanelState {
  private snapshot: AgentPanelSnapshot;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(
    private readonly storage: PanelStorage | undefined = browserStorage(),
    private readonly maxWidth: () => number = () =>
      Math.max(AGENT_PANEL_MIN_WIDTH, Math.round(window.innerWidth * 0.6)),
  ) {
    this.snapshot = { ...this.load(), focusTick: 0 };
  }

  get(): AgentPanelSnapshot {
    return this.snapshot;
  }

  setOpen(open: boolean): void {
    this.update({ open });
  }

  toggle(): void {
    this.setOpen(!this.snapshot.open);
  }

  setWidth(width: number): void {
    this.update({ width: this.clamp(width) });
  }

  /** Opens the panel and asks the chat input to take focus. */
  focus(): void {
    this.update({ open: true, focusTick: this.snapshot.focusTick + 1 });
  }

  clamp(width: number): number {
    return Math.min(
      this.maxWidth(),
      Math.max(AGENT_PANEL_MIN_WIDTH, Math.round(width)),
    );
  }

  private update(patch: Partial<AgentPanelSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    this.save();
    this.changed.fire();
  }

  private load(): Pick<AgentPanelSnapshot, "open" | "width"> {
    try {
      const stored = JSON.parse(
        this.storage?.getItem(STORAGE_KEY) ?? "null",
      ) as {
        open?: unknown;
        width?: unknown;
      } | null;
      return {
        open: typeof stored?.open === "boolean" ? stored.open : true,
        width:
          typeof stored?.width === "number"
            ? this.clamp(stored.width)
            : AGENT_PANEL_DEFAULT_WIDTH,
      };
    } catch {
      return { open: true, width: AGENT_PANEL_DEFAULT_WIDTH };
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(
        STORAGE_KEY,
        JSON.stringify({
          open: this.snapshot.open,
          width: this.snapshot.width,
        }),
      );
    } catch {
      // Remembering is a convenience; the panel works without it.
    }
  }
}
