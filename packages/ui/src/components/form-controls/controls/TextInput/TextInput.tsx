import type React from "react";
import { forwardRef } from "react";
import { cn } from "../../../../styling/cn";
import {
  FIELD_HEIGHT_CLASS,
  FIELD_PADDING_CLASS,
  fieldControlClass,
  fieldVariants,
} from "../../field";

/** Classes that make any element look like a TextInput (used by textareas and read-only views). */
const textInputVariants = (): string =>
  cn(
    fieldVariants(),
    fieldControlClass,
    FIELD_HEIGHT_CLASS,
    FIELD_PADDING_CLASS,
  );

export type TextInputProps = Omit<React.ComponentProps<"input">, "size"> & {
  hasError?: boolean;
};

const TextInput = forwardRef<HTMLInputElement, TextInputProps>(
  ({ className, hasError, ...props }, ref) => (
    <input
      ref={ref}
      data-slot="input"
      aria-invalid={hasError}
      className={cn(
        fieldVariants(),
        fieldControlClass,
        FIELD_HEIGHT_CLASS,
        FIELD_PADDING_CLASS,
        className,
      )}
      {...props}
    />
  ),
);

TextInput.displayName = "TextInput";

export { TextInput, textInputVariants };
