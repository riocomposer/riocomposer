import type { Diagnostic } from "@riocomposer/timeline";
import { cn } from "@riocomposer/ui";

export type ProblemsProps = { diagnostics: Diagnostic[] };

/** A list of problems, errors first, each with where it is. */
export const Problems = ({ diagnostics }: ProblemsProps) => {
  const order = { error: 0, warning: 1, info: 2 };
  const sorted = [...diagnostics].sort(
    (a, b) => order[a.severity] - order[b.severity],
  );
  if (sorted.length === 0)
    return <p className="text-muted-foreground text-xs">No problems.</p>;
  return (
    <ul className="selectable space-y-1 text-xs">
      {sorted.map((d, i) => (
        <li key={`${d.file}-${d.path}-${i}`} className="flex gap-2">
          <span
            className={cn(
              "w-14 shrink-0 font-medium",
              d.severity === "error" && "text-destructive",
              d.severity === "warning" && "text-warning",
              d.severity === "info" && "text-info",
            )}
          >
            {d.severity}
          </span>
          <span>
            {(d.file || d.path) && (
              <span className="font-mono text-muted-foreground">
                {[d.file, d.path].filter(Boolean).join(" ")}{" "}
              </span>
            )}
            {d.message}
          </span>
        </li>
      ))}
    </ul>
  );
};
