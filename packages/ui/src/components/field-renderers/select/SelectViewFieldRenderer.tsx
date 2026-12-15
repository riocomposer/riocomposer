import type { ViewFieldRendererProps } from "../types";
import { ViewFieldWrapper } from "../ViewFieldWrapper";

export const SelectViewFieldRenderer = ({
  fieldState,
  metadata,
}: ViewFieldRendererProps) => {
  const value = fieldState.state.value;
  const option = metadata.options?.find((o) => o.value === value);
  return (
    <ViewFieldWrapper variant="singleLine">
      {option?.label ?? String(value ?? "")}
    </ViewFieldWrapper>
  );
};
