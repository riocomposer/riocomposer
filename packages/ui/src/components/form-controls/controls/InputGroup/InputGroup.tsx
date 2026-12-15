import type React from "react";
import { forwardRef } from "react";
import { cn } from "../../../../styling/cn";
import {
  FIELD_HEIGHT_CLASS,
  FIELD_PADDING_CLASS,
  fieldControlClass,
  fieldVariants,
} from "../../field";

export type InputGroupProps = React.ComponentProps<"div"> & {
  hasError?: boolean;
};

/**
 * A field made of several parts — icons, buttons, an input or textarea —
 * that looks and focuses exactly like a TextInput. Put InputGroupInput or
 * InputGroupTextarea inside, with InputGroupAddon around them. Single-line by
 * default; pass `className="h-auto"` around a textarea so it can grow.
 */
export const InputGroup = forwardRef<HTMLDivElement, InputGroupProps>(
  ({ className, hasError, ...props }, ref) => (
    <div
      ref={ref}
      data-slot="input-group"
      aria-invalid={hasError}
      className={cn(
        fieldVariants(),
        FIELD_HEIGHT_CLASS,
        FIELD_PADDING_CLASS,
        "gap-2 bg-transparent",
        className,
      )}
      {...props}
    />
  ),
);
InputGroup.displayName = "InputGroup";

export type InputGroupInputProps = React.ComponentProps<"input">;

export const InputGroupInput = forwardRef<
  HTMLInputElement,
  InputGroupInputProps
>(({ className, ...props }, ref) => (
  <input
    ref={ref}
    data-slot="input-group-control"
    className={cn(fieldControlClass, "flex-1 self-stretch", className)}
    {...props}
  />
));
InputGroupInput.displayName = "InputGroupInput";

export type InputGroupTextareaProps = React.ComponentProps<"textarea">;

export const InputGroupTextarea = forwardRef<
  HTMLTextAreaElement,
  InputGroupTextareaProps
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    data-slot="input-group-control"
    className={cn(fieldControlClass, "flex-1 resize-none py-1.5", className)}
    {...props}
  />
));
InputGroupTextarea.displayName = "InputGroupTextarea";

export type InputGroupAddonProps = React.ComponentProps<"div">;

/** An icon, label or button inside an InputGroup. */
export const InputGroupAddon = ({
  className,
  ...props
}: InputGroupAddonProps) => (
  <div
    data-slot="input-group-addon"
    className={cn(
      "flex shrink-0 items-center gap-1 text-muted-foreground",
      className,
    )}
    {...props}
  />
);
