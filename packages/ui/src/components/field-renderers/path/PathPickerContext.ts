import { createContext } from "react";

export type PathPickerOptions = {
  kind: "folder" | "file";
  title?: string;
  defaultPath?: string;
};

export type PathCheckOptions = {
  kind: "folder" | "file";
  /** When false, a missing path is fine if its parent exists. */
  mustExist: boolean;
};

export type PathCheckResult = { ok: boolean; message: string };

/**
 * What the "path" field renderer needs from the app: a native picker and a
 * way to check a path. `@riocomposer/ui` has no backend, so the app provides it;
 * without a provider the field is a plain text input.
 */
export type PathPicker = {
  pick(options: PathPickerOptions): Promise<string | undefined>;
  check?(path: string, options: PathCheckOptions): Promise<PathCheckResult>;
};

export const PathPickerContext = createContext<PathPicker | undefined>(
  undefined,
);
