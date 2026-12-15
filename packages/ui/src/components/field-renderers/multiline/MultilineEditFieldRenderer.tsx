import type React from "react";
import { useLayoutEffect, useRef } from "react";
import { cn } from "../../../styling/cn";
import type { EditFieldLifecycle } from "../../form/FormFieldRenderer/renderer-factory";
import { textInputVariants } from "../../form-controls/controls/TextInput/TextInput";
import type { EditFieldRendererProps, EditFieldRendererResult } from "../types";

/**
 * Adjusts the textarea height to fit its content without scrollbars.
 * Setting height to 'auto' first resets the height so scrollHeight is recalculated.
 */
const adjustTextareaHeight = (textarea: HTMLTextAreaElement) => {
  textarea.style.height = "auto";
  textarea.style.height = `${textarea.scrollHeight}px`;
};

export const MultilineEditFieldRenderer = ({
  fieldState,
  hasError,
  metadata,
}: EditFieldRendererProps): EditFieldRendererResult => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Keep the (possibly hidden) textarea sized to its content on every render so
  // external value changes (e.g. switching records) are picked up. Otherwise it
  // would enter edit mode at a stale height and visibly jump once resized.
  useLayoutEffect(() => {
    if (textareaRef.current) {
      adjustTextareaHeight(textareaRef.current);
    }
  });

  const lifecycle: EditFieldLifecycle = {
    onEnterEdit: () => {
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          // Move cursor to the end
          const length = textareaRef.current.value.length;
          textareaRef.current.setSelectionRange(length, length);
          adjustTextareaHeight(textareaRef.current);
        }
      }, 0);
    },
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    fieldState.handleChange(e.target.value);
    adjustTextareaHeight(e.target);
  };

  const element = (
    <textarea
      ref={textareaRef}
      id={fieldState.name}
      name={fieldState.name}
      onBlur={fieldState.handleBlur}
      value={fieldState.state.value ?? ""}
      onChange={handleChange}
      placeholder={metadata.description}
      aria-invalid={hasError}
      className={cn(
        textInputVariants(),
        "min-h-24 resize-none overflow-hidden",
      )}
      rows={3}
    />
  );

  return { element, lifecycle };
};
