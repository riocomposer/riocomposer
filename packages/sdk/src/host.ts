import type { CommandSpec } from "@riocomposer/core";
import type { Disposable } from "./common/disposable";
import type { ExtensionInfo } from "./common/extension";
import type { FileSystem } from "./common/fs";
import type { RiocomposerPaths } from "./common/paths";
import type {
  RenderOptions,
  RenderRequest,
  RenderResult,
} from "./common/render";

export type { Disposable } from "./common/disposable";
export type {
  DirectoryEntry,
  FileChange,
  FileStat,
  FileSystem,
  FileType,
} from "./common/fs";
export type { RiocomposerPaths } from "./common/paths";
export type {
  RenderedFrame,
  RenderOptions,
  RenderOutput,
  RenderRequest,
  RenderResult,
} from "./common/render";

/** JSON Schema describing a tool's parameters (TypeBox schemas qualify). */
export type JsonSchema = Record<string, unknown>;

export type AgentToolResult = {
  /** What the model sees. */
  text: string;
  isError?: boolean;
  /** Images shown to the model, e.g. screenshots. Base64 without a data: prefix. */
  images?: { data: string; mimeType: string }[];
  /** Extra structured data for UIs; not sent to the model. */
  details?: unknown;
};

export type AgentToolContext = {
  signal: AbortSignal | undefined;
  /** Streams partial output to the UI while the tool runs. */
  update(partialText: string): void;
};

export type AgentToolDefinition<TParams = any> = {
  /** snake_case, unique across all extensions, e.g. "jira_search". */
  name: string;
  label?: string;
  /** Tells the model when and how to use the tool. */
  description: string;
  parameters: JsonSchema;
  execute(
    params: TParams,
    ctx: AgentToolContext,
  ): Promise<AgentToolResult | string> | AgentToolResult | string;
};

export type Logger = {
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
};

export type SecretsApi = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
  /** Asks the user for a secret in a masked dialog and stores it. */
  prompt(key: string, title: string): Promise<string | undefined>;
};

export type HostContext = {
  extension: Pick<ExtensionInfo, "id" | "displayName" | "path">;
  paths: RiocomposerPaths;
  /**
   * Commands that run here, in the main process (ADR 0030): the palette, the
   * agent, MCP clients and every other surface reach them through the router.
   * Define them with `defineCommand` from `@riocomposer/core`.
   */
  /** Shows a short message to the person, if a window is open. */
  notify(message: string, level?: "info" | "error"): void;
  commands: {
    register(command: CommandSpec): Disposable;
    /** Runs any command, here or in the workbench, as code acting for the original caller. */
    execute<TResult = unknown>(id: string, args?: unknown): Promise<TResult>;
  };
  /** Methods the extension's widgets can call via `ctx.host.call(...)`. */
  rpc: {
    handle(
      method: string,
      handler: (...args: any[]) => unknown | Promise<unknown>,
    ): Disposable;
    emit(event: string, payload?: unknown): void;
  };
  secrets: SecretsApi;
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
  };
  fs: FileSystem;
  log: Logger;
  /**
   * Draws a project in a hidden window with the same compositor as the
   * viewport, and writes a video or returns pictures.
   */
  render(
    request: RenderRequest,
    options?: RenderOptions,
  ): Promise<RenderResult>;
  /** How Riocomposer was started: its command-line arguments, e.g. `--workspace=/path` from `rio <folder>`. */
  launch: { args: readonly string[] };
};

export type HostExtension = {
  activate(
    ctx: HostContext,
    // biome-ignore lint/suspicious/noConfusingVoidType: activate() may simply return nothing
  ): void | Disposable[] | Promise<void | Disposable[]>;
};

export const defineHostExtension = (extension: HostExtension): HostExtension =>
  extension;

/** For the main process's own agent tools (the command gateway); extensions add commands, not tools. */
export const defineAgentTool = <TParams>(
  tool: AgentToolDefinition<TParams>,
): AgentToolDefinition<TParams> => tool;
