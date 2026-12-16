import type { ViewFieldRendererProps } from "../types";
import { EmptyValue, ViewFieldWrapper } from "../ViewFieldWrapper";

/** A colour swatch with its value. */
export const ColorViewFieldRenderer = ({
  fieldState,
}: ViewFieldRendererProps) => {
  const value: string = fieldState.state.value || "";
  return (
    <ViewFieldWrapper variant="singleLine">
      {value ? (
        <span className="inline-flex items-center gap-2">
          <span
            className="inline-block size-4 rounded border border-input"
            style={{ background: value }}
          />
          <span className="font-mono text-xs">{value}</span>
        </span>
      ) : (
        <EmptyValue />
      )}
    </ViewFieldWrapper>
  );
};
