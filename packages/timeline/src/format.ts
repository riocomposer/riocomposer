import { type Diagnostic, formatPath } from "./diagnostics";
import {
  FILE_SCHEMAS,
  type FileKind,
  type ProjectFile,
  type Timeline,
  type WorkspaceFile,
} from "./schema";

/** The format each file kind is written in today. */
export const CURRENT_FORMAT: Record<FileKind, number> = {
  workspace: 1,
  project: 1,
  timeline: 4,
};

type Upgrade = (json: Record<string, unknown>) => Record<string, unknown>;

/** `UPGRADES[kind][n]` turns format n into n + 1. Each format change adds one, with a test on a format-n fixture. */
export const UPGRADES: Record<FileKind, Record<number, Upgrade>> = {
  workspace: {},
  project: {},
  timeline: {
    // 2 added clip `effects` and `transition`; a format-1 timeline is already a valid format-2 one.
    1: (json) => json,
    // 3 added marker `cue` and params that follow cues; a format-2 timeline is already a valid format-3 one.
    2: (json) => json,
    // 4 added marker `beat` and clip `beats` (compositions); a format-3 timeline is already a valid format-4 one.
    3: (json) => json,
  },
};

type FileValue = {
  workspace: WorkspaceFile;
  project: ProjectFile;
  timeline: Timeline;
};

export type ParsedFile<K extends FileKind> = {
  value?: FileValue[K];
  diagnostics: Diagnostic[];
  /** Made by a newer Rio: read it, never write it. */
  newer: boolean;
  /** The format it was written in, when it was older than today's. */
  upgradedFrom?: number;
};

/** Reads a Rio file: JSON text or an already-parsed value, upgraded to today's format, then validated. */
export const parseFile = <K extends FileKind>(
  kind: K,
  input: string | unknown,
  file?: string,
): ParsedFile<K> => {
  const fail = (message: string, path?: string): ParsedFile<K> => ({
    diagnostics: [{ severity: "error", file, path, message }],
    newer: false,
  });

  let json: unknown = input;
  if (typeof input === "string") {
    try {
      json = JSON.parse(input);
    } catch (error) {
      return fail(`Not valid JSON: ${(error as Error).message}`);
    }
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    return fail("Expected a JSON object.");
  }
  const format = (json as { format?: unknown }).format;
  if (typeof format !== "number" || !Number.isInteger(format) || format < 1) {
    return fail(
      `Missing "format": add "format": ${CURRENT_FORMAT[kind]} at the top.`,
      "format",
    );
  }
  const current = CURRENT_FORMAT[kind];
  if (format > current) {
    return {
      diagnostics: [
        {
          severity: "error",
          file,
          path: "format",
          message: `Made by a newer Rio (format ${format}; this Rio reads up to ${current}). Update Rio to edit it.`,
        },
      ],
      newer: true,
    };
  }

  let upgraded = json as Record<string, unknown>;
  for (let n = format; n < current; n++) {
    const step = UPGRADES[kind][n];
    if (!step) return fail(`No upgrade from format ${n}.`, "format");
    upgraded = { ...step(upgraded), format: n + 1 };
  }

  const result = FILE_SCHEMAS[kind].safeParse(upgraded);
  if (!result.success) {
    return {
      diagnostics: result.error.issues.map((issue) => ({
        severity: "error" as const,
        file,
        path: formatPath(issue.path) || undefined,
        message: issue.message,
      })),
      newer: false,
    };
  }
  return {
    value: result.data as FileValue[K],
    diagnostics: [],
    newer: false,
    upgradedFrom: format < current ? format : undefined,
  };
};
