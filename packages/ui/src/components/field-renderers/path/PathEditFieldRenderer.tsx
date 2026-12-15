import { FolderOpen } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { Button } from "../../buttons/Button/Button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "../../form-controls/controls/InputGroup/InputGroup";
import type { EditFieldRendererProps, EditFieldRendererResult } from "../types";
import { type PathCheckResult, PathPickerContext } from "./PathPickerContext";

export const PathEditFieldRenderer = ({
  fieldState,
  hasError,
  metadata,
}: EditFieldRendererProps): EditFieldRendererResult => {
  const picker = useContext(PathPickerContext);
  const kind = metadata.pathKind ?? "folder";
  const mustExist = metadata.pathMustExist ?? true;
  const label = kind === "folder" ? "Choose a folder" : "Choose a file";
  const value: string = fieldState.state.value ?? "";
  const [status, setStatus] = useState<PathCheckResult | undefined>();

  useEffect(() => {
    const check = picker?.check;
    if (!check || !value.trim()) {
      setStatus(undefined);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      check(value, { kind, mustExist })
        .then((result) => current && setStatus(result))
        .catch(() => current && setStatus(undefined));
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [picker, value, kind, mustExist]);

  const element = (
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
                const picked = await picker.pick({
                  kind,
                  title: metadata.label,
                  defaultPath: value || undefined,
                });
                if (picked === undefined) return;
                fieldState.handleChange(picked);
                fieldState.handleBlur();
              }}
            >
              <FolderOpen />
            </Button>
          </InputGroupAddon>
        )}
      </InputGroup>
      {status && (
        <div
          className={`mt-1 text-xs ${status.ok ? "text-success" : "text-destructive"}`}
        >
          {status.message}
        </div>
      )}
    </div>
  );
  return { element };
};
