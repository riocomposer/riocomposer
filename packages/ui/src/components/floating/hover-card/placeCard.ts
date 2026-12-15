export type Box = { top: number; left: number; width: number; height: number };

export type Placement = {
  top: number;
  left: number;
  /** Which side of the trigger it ended up on. */
  side: "below" | "above";
};

const GAP = 6;
const MARGIN = 8;

/**
 * Where to put a floating card: under the trigger, flipped above when there
 * is no room below (and more room above), and kept inside the viewport.
 */
export const placeCard = (
  trigger: Box,
  card: { width: number; height: number },
  viewport: { width: number; height: number },
): Placement => {
  const below = trigger.top + trigger.height + GAP;
  const spaceBelow = viewport.height - below - MARGIN;
  const spaceAbove = trigger.top - GAP - MARGIN;
  const above = card.height > spaceBelow && spaceAbove > spaceBelow;
  const top = above ? trigger.top - GAP - card.height : below;
  const left = Math.min(
    Math.max(MARGIN, trigger.left),
    Math.max(MARGIN, viewport.width - card.width - MARGIN),
  );
  return {
    top: Math.max(MARGIN, top),
    left,
    side: above ? "above" : "below",
  };
};
