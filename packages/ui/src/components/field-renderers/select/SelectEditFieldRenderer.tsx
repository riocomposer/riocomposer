import { Select } from "../../form-controls/controls/Select/Select";
import type { EditFieldRendererProps, EditFieldRendererResult } from "../types";

export const SelectEditFieldRenderer = ({
  fieldState,
  hasError,
  metadata,
}: EditFieldRendererProps): EditFieldRendererResult => {
  const element = (
    <Select
      id={fieldState.name}
      options={metadata.options ?? []}
      value={fieldState.state.value}
      onChange={(value) => {
        fieldState.handleChange(value);
        fieldState.handleBlur();
      }}
      placeholder={metadata.placeholder}
      hasError={hasError}
    />
  );
  return { element, autoCommit: true };
};
