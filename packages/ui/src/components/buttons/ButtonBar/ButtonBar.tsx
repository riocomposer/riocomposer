import { cva, type VariantProps } from "class-variance-authority";
import type React from "react";
import { forwardRef } from "react";
import { cn } from "../../../styling/cn";

const buttonBarVariants = cva("flex flex-wrap items-center gap-2", {
  variants: {
    alignment: {
      left: "justify-start",
      center: "justify-center",
      right: "justify-end",
    },
    variant: {
      transparent: "",
      muted: "bg-muted rounded-lg p-2",
    },
  },
  defaultVariants: {
    alignment: "right",
    variant: "transparent",
  },
});

export interface ButtonBarProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof buttonBarVariants> {}

/**
 * The one way to lay out a group of buttons: right-aligned by default, the
 * primary action last, the same gap everywhere. It has no padding of its own;
 * whoever places it decides the space around it.
 */
const ButtonBar = forwardRef<HTMLDivElement, ButtonBarProps>(
  ({ className, alignment, variant, children, ...props }, ref) => {
    return (
      <div
        className={cn(buttonBarVariants({ alignment, variant }), className)}
        ref={ref}
        {...props}
      >
        {children}
      </div>
    );
  },
);

ButtonBar.displayName = "ButtonBar";

export { ButtonBar, buttonBarVariants };
