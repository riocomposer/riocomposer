import type React from "react";

export type IconComponent = React.ComponentType<{
  size?: number;
  className?: string;
}>;

export type MenuItem = {
  id: string;
  label: string;
  subtitle?: string;
  icon?: IconComponent;
  /** Right-aligned hint, typically the keybinding that triggers the item. */
  hint?: string;
  disabled?: boolean;
  /** A star at the end of the row that toggles without choosing the item, e.g. to watch it. */
  star?: { on: boolean; title: string; onToggle: () => void };
  onExecute?: () => void | Promise<void>;
  /** Called when the item receives keyboard focus; used for previews. */
  onFocus?: () => void;
  children?: MenuItem[];
};
