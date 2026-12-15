import { cn } from "../../styling/cn";
import { Skeleton } from "./Skeleton";

export type ListSkeletonProps = {
  rows?: number;
  /** Tab buttons above the list. */
  tabs?: number;
  className?: string;
};

/** A loading list laid out like rows with a title, a subtitle and a few tags. */
export const ListSkeleton = ({
  rows = 8,
  tabs = 0,
  className,
}: ListSkeletonProps) => (
  <div
    role="status"
    aria-label="Loading"
    className={cn("mx-auto flex max-w-5xl flex-col gap-4 p-6", className)}
  >
    {tabs > 0 && (
      <div className="flex gap-2">
        {Array.from({ length: tabs }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are positional
          <Skeleton key={i} className="h-7 w-32" />
        ))}
      </div>
    )}
    <div className="flex flex-col divide-y rounded-md border">
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are positional
        <div key={i} className="flex items-center gap-3 px-4 py-3">
          <Skeleton className="h-6 w-14 shrink-0" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="hidden h-6 w-20 shrink-0 sm:block" />
          <Skeleton className="hidden h-6 w-24 shrink-0 sm:block" />
        </div>
      ))}
    </div>
  </div>
);

/** A loading document: a heading and paragraphs of text. */
export const TextSkeleton = ({ className }: { className?: string }) => (
  <div
    role="status"
    aria-label="Loading"
    className={cn("flex flex-col gap-3 p-6", className)}
  >
    <Skeleton className="h-7 w-1/2" />
    {[100, 92, 96, 60, 100, 88, 94, 40].map((width, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are positional
      <Skeleton key={i} className="h-4" style={{ width: `${width}%` }} />
    ))}
  </div>
);

/** A loading form: sections of a label and a field. */
export const FormSkeleton = ({ className }: { className?: string }) => (
  <div
    role="status"
    aria-label="Loading"
    className={cn("mx-auto flex max-w-3xl flex-col gap-6 p-6", className)}
  >
    {Array.from({ length: 3 }, (_, section) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are positional
      <div key={section} className="flex flex-col gap-3">
        <Skeleton className="h-5 w-40" />
        {Array.from({ length: 3 }, (_, field) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: placeholders are positional
          <div key={field} className="flex flex-col gap-1.5">
            <Skeleton className="h-3 w-28" />
            <Skeleton className="h-8 w-full" />
          </div>
        ))}
      </div>
    ))}
  </div>
);
