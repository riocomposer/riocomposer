import { ListFilter } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { Button } from "../../buttons/Button/Button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../../form-controls/controls/InputGroup/InputGroup";
import { Skeleton } from "../../skeleton/Skeleton";
import type { EditFieldRendererProps, EditFieldRendererResult } from "../types";
import { FieldPickerContext } from "./PickerContext";

/** A text field with a button that runs an action of the app, such as choosing from a list it loads. */
export const PickerEditFieldRenderer = ({
  fieldState,
  hasError,
  metadata,
}: EditFieldRendererProps): EditFieldRendererResult => {
  const picker = useContext(FieldPickerContext);
  const label = metadata.pickerLabel ?? "Choose";
  const value: string = fieldState.state.value ?? "";
  const [meaning, setMeaning] = useState<string | undefined>();
  const [describing, setDescribing] = useState(false);
  const describe = picker?.describe;
  const action = metadata.pickerAction ?? "";

  useEffect(() => {
    if (!describe || !value.trim()) {
      setMeaning(undefined);
      setDescribing(false);
      return;
    }
    let current = true;
    setDescribing(true);
    const timer = setTimeout(() => {
      describe(action, value)
        .then((text) => current && setMeaning(text))
        .catch(() => current && setMeaning(undefined))
        .finally(() => current && setDescribing(false));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [describe, action, value]);

  return {
    element: (
      <div>
        <InputGroup hasError={hasError}>
          <InputGroupInput
            id={fieldState.name}
            name={fieldState.name}
            type="text"
            value={value}
            onBlur={fieldState.handleBlur}
            onChange={(event) => fieldState.handleChange(event.target.value)}
            placeholder={metadata.placeholder ?? metadata.description}
          />
          {picker && (
            <InputGroupAddon>
              <Button
                type="button"
                size="icon"
                className="-mr-1.5 size-6 text-muted-foreground"
                aria-label={label}
                title={label}
                onClick={async () => {
                  const picked = await picker.pick(
                    metadata.pickerAction ?? "",
                    value,
                  );
                  if (picked === undefined) return;
                  fieldState.handleChange(picked);
                  fieldState.handleBlur();
                }}
              >
                <ListFilter />
              </Button>
            </InputGroupAddon>
          )}
        </InputGroup>
        {describing ? (
          <Skeleton className="mt-1.5 h-4 w-40" />
        ) : (
          meaning && (
            <div className="mt-1 text-muted-foreground text-xs">{meaning}</div>
          )
        )}
      </div>
    ),
  };
};
