import type React from "react";
import { useRef } from "react";
import type { EditFieldLifecycle } from "../../form/FormFieldRenderer/renderer-factory";
import { TextInput } from "../../form-controls/controls/TextInput/TextInput";
import type { EditFieldRendererProps, EditFieldRendererResult } from "../types";

const asPickerValue = (value: string) =>
  /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : /^#[0-9a-f]{3}$/i.test(value)
      ? `#${[...value.slice(1)].map((c) => c + c).join("")}`
      : /^#[0-9a-f]{8}$/i.test(value)
        ? value.slice(0, 7)
        : "#000000";

/** A colour as `#rrggbb`: the system colour picker beside the text, which also takes `#rgb` and `#rrggbbaa`. */
export const ColorEditFieldRenderer = ({
  fieldState,
  hasError,
  metadata,
}: EditFieldRendererProps): EditFieldRendererResult => {
  const inputRef = useRef<HTMLInputElement>(null);
  const value: string = fieldState.state.value ?? "";
  const lifecycle: EditFieldLifecycle = {
    onEnterEdit: () => {
      setTimeout(() => inputRef.current?.focus(), 0);
    },
  };
  const element = (
    <div className="flex items-center gap-2">
      <input
        type="color"
        aria-label={`${fieldState.name} colour`}
        className="h-6 w-8 shrink-0 cursor-pointer rounded border border-input bg-transparent p-0"
        value={asPickerValue(value)}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
          fieldState.handleChange(e.target.value)
        }
      />
      <TextInput
        ref={inputRef}
        id={fieldState.name}
        name={fieldState.name}
        onBlur={fieldState.handleBlur}
        type="text"
        value={value}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
          fieldState.handleChange(e.target.value)
        }
        placeholder={metadata.placeholder ?? "#rrggbb"}
        hasError={hasError}
      />
    </div>
  );
  return { element, lifecycle };
};
