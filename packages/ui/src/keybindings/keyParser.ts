const MODIFIER_ORDER = ["meta", "ctrl", "alt", "shift"] as const;

const MODIFIER_ALIASES: Record<string, (typeof MODIFIER_ORDER)[number]> = {
  meta: "meta",
  cmd: "meta",
  command: "meta",
  ctrl: "ctrl",
  control: "ctrl",
  alt: "alt",
  option: "alt",
  shift: "shift",
};

const KEY_ALIASES: Record<string, string> = {
  " ": "space",
  arrowup: "up",
  arrowdown: "down",
  arrowleft: "left",
  arrowright: "right",
  esc: "escape",
  return: "enter",
};

const normalizeKeyName = (key: string): string => {
  const lower = key.toLowerCase();
  return KEY_ALIASES[lower] ?? lower;
};

/**
 * Normalizes a single key press like "Cmd+Shift+P" into the canonical
 * "meta+shift+p" form, so user-written bindings and events compare equal.
 */
export const normalizeKeyPress = (keyPress: string): string => {
  const modifiers = new Set<string>();
  let key = "";
  for (const raw of keyPress.split("+")) {
    const part = raw.trim().toLowerCase();
    if (!part) continue;
    const modifier = MODIFIER_ALIASES[part];
    if (modifier) {
      modifiers.add(modifier);
    } else {
      key = normalizeKeyName(part);
    }
  }
  return [...MODIFIER_ORDER.filter((m) => modifiers.has(m)), key].join("+");
};

/** Splits a chord such as "ctrl+k ctrl+c" into normalized key presses. */
export const parseChord = (keys: string): string[] =>
  keys
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .map(normalizeKeyPress);

export type KeyEventLike = Pick<
  KeyboardEvent,
  "key" | "code" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;

export const normalizeEventKey = (event: KeyEventLike): string => {
  const parts: string[] = [];
  if (event.metaKey) parts.push("meta");
  if (event.ctrlKey) parts.push("ctrl");
  if (event.altKey) parts.push("alt");
  if (event.shiftKey) parts.push("shift");
  // With alt held, macOS reports composed characters (e.g. "∂") in `key`;
  // fall back to the physical key code for letters and digits.
  const fromCode = /^(Key|Digit)(.)$/.exec(event.code ?? "");
  const key =
    event.altKey && fromCode?.[2] ? fromCode[2] : normalizeKeyName(event.key);
  parts.push(key.toLowerCase());
  return parts.join("+");
};

export const hasCommandModifier = (keyPress: string): boolean =>
  keyPress.startsWith("meta+") || keyPress.includes("ctrl+");

const DISPLAY_SYMBOLS: Record<string, string> = {
  meta: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  shift: "⇧",
  enter: "↵",
  escape: "Esc",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
  space: "Space",
};

/** Formats "meta+shift+p" as "⌘⇧P" for display in menus and the palette. */
export const formatKeybinding = (keys: string): string =>
  parseChord(keys)
    .map((press) =>
      press
        .split("+")
        .map(
          (part) =>
            DISPLAY_SYMBOLS[part] ??
            (part.length === 1 ? part.toUpperCase() : part),
        )
        .join(""),
    )
    .join(" ");
