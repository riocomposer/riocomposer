import type React from "react";
import { cn } from "../../styling/cn";

export type SkeletonProps = React.HTMLAttributes<HTMLDivElement>;

/**
 * A grey pulsing block that stands in for content that is still loading. Give it
 * a size with `className` (`h-4 w-48`); lay several out roughly like the content.
 */
export const Skeleton = ({ className, ...props }: SkeletonProps) => (
  <div
    aria-hidden="true"
    className={cn("animate-pulse rounded-md bg-foreground/10", className)}
    {...props}
  />
);
