import type React from "react";
import { forwardRef } from "react";
import { cn } from "../../../styling/cn";
import { Label } from "../Label/Label";

export type FormControlProps = React.HTMLAttributes<HTMLDivElement> & {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: React.ReactElement<{ id?: string }>;
};

export const FormControl = forwardRef<HTMLDivElement, FormControlProps>(
  ({ className, label, hint, error, required, children, ...props }, ref) => {
    const childId = children.props.id;

    return (
      <div
        ref={ref}
        className={cn("flex flex-col gap-1", className)}
        data-component="FormControl"
        {...props}
      >
        {label && (
          <Label htmlFor={childId} required={required}>
            {label}
          </Label>
        )}
        <div className="min-w-0">
          {children}
          {hint && !error && (
            <div
              id={`${childId}-hint`}
              className="mt-1 text-xs text-muted-foreground"
            >
              {hint}
            </div>
          )}
          {error && (
            <div
              id={`${childId}-error`}
              className="mt-1 text-xs text-destructive"
            >
              {error}
            </div>
          )}
        </div>
      </div>
    );
  },
);

FormControl.displayName = "FormControl";
