export type Severity = "error" | "warning" | "info";

/** One problem found in a Rio file, precise enough for a person or a model to fix it. */
export type Diagnostic = {
  severity: Severity;
  /** The file, relative to the workspace when known. */
  file?: string;
  /** Where in the file, e.g. `tracks[0].clips[1].start`. */
  path?: string;
  message: string;
};

export const formatPath = (path: readonly PropertyKey[]): string =>
  path
    .map((part, i) =>
      typeof part === "number"
        ? `[${part}]`
        : `${i === 0 ? "" : "."}${String(part)}`,
    )
    .join("");

export const hasErrors = (diagnostics: readonly Diagnostic[]): boolean =>
  diagnostics.some((d) => d.severity === "error");

export const formatDiagnostic = (d: Diagnostic): string =>
  `${d.severity}: ${[d.file, d.path].filter(Boolean).join(" ")}${d.file || d.path ? ": " : ""}${d.message}`;
