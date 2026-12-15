import { cva } from "class-variance-authority";

/**
 * The one definition of what a text field looks like: surface, border,
 * radius, focus, invalid and disabled states. Every text control in Riocomposer
 * (TextInput, SearchTextInput, Select, InputGroup) is built on it, so they
 * can't drift apart. `focus-within` matches the element itself too, so the
 * same classes work on a bare <input> and on a frame around one.
 */
export const fieldVariants = cva([
  "flex w-full min-w-0 items-center",
  "rounded-md border border-input bg-background text-sm",
  "transition-[color,border-color,box-shadow] outline-none",
  "focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/25",
  "aria-invalid:border-destructive aria-invalid:ring-destructive/20",
  "has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
  "disabled:cursor-not-allowed disabled:opacity-50",
]);

/** The text element inside a field: no surface of its own, the field draws it. */
export const fieldControlClass = [
  "min-w-0 bg-transparent outline-none",
  "placeholder:text-muted-foreground",
  "selection:bg-primary selection:text-primary-foreground",
  "disabled:cursor-not-allowed",
].join(" ");

/** Height and padding of a single-line field. A group holding a textarea overrides the height with `h-auto`. */
export const FIELD_HEIGHT_CLASS = "h-8";
export const FIELD_PADDING_CLASS = "px-2.5";
