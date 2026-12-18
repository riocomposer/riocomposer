import { z } from "zod";

/**
 * Who runs a command (ADR 0030). Only an `agent` is asked to approve a command
 * marked `approval: "agent"`; a person's click is the approval, and `code` is
 * one command calling another.
 */
export type Caller =
  | { kind: "person"; via?: string }
  | { kind: "agent"; agent: string }
  | { kind: "code" };

export const PERSON: Caller = { kind: "person" };
export const CODE: Caller = { kind: "code" };

/** Where a command's `execute` runs: in the main process with the host halves, or in the workbench. */
export type CommandRuns = "host" | "ui";

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/** A result made of parts an agent sees, such as pictures; anything else a command returns is sent as JSON. */
export type CommandContent = { kind: "content"; parts: ContentPart[] };

export const text = (value: string): ContentPart => ({
  type: "text",
  text: value,
});

/** A picture, base64 without a `data:` prefix. */
export const image = (data: string, mimeType = "image/png"): ContentPart => ({
  type: "image",
  data,
  mimeType,
});

export const content = (...parts: ContentPart[]): CommandContent => ({
  kind: "content",
  parts,
});

export const isCommandContent = (value: unknown): value is CommandContent =>
  typeof value === "object" &&
  value !== null &&
  (value as CommandContent).kind === "content" &&
  Array.isArray((value as CommandContent).parts);

/** What every command says about itself, wherever it runs. */
export type CommandMeta = {
  /** Namespaced, e.g. `timeline.addMarker`. */
  id: string;
  title: string;
  /** Shown before the title in the palette, e.g. "Layout: Split Right". */
  category?: string;
  /** What it does and returns, for people and for agents choosing a command. */
  description?: string;
  /** Not listed in the palette; agents still see it. */
  hidden?: boolean;
  /**
   * "agent": an agent running it is asked to approve first, and nothing
   * happens without a yes. Mark every command that changes the user's data
   * or starts work in the world.
   */
  approval?: "agent";
};

/** How a command reaches the others: through the router, wherever they run. */
export type CommandContext = {
  caller: Caller;
  commands: {
    execute<TResult = unknown>(id: string, args?: unknown): Promise<TResult>;
  };
};

export type CommandSpec<TArgs = any, TResult = unknown> = CommandMeta & {
  /** The arguments: validated before `execute`, and shown to agents as JSON Schema. */
  args?: z.ZodType<TArgs>;
  /** What running it with these arguments will do, as a sentence a person can approve. */
  describe?: (args: TArgs) => string;
  execute: (args: TArgs, ctx: CommandContext) => TResult | Promise<TResult>;
};

/** Defines a command once; its args' type comes from the Zod schema (ADR 0030). */
export function defineCommand<S extends z.ZodType, TResult>(
  spec: CommandMeta & {
    args: S;
    describe?: (args: z.output<S>) => string;
    execute: (
      args: z.output<S>,
      ctx: CommandContext,
    ) => TResult | Promise<TResult>;
  },
): CommandSpec<z.output<S>, TResult>;
export function defineCommand<TResult>(
  spec: CommandMeta & {
    args?: undefined;
    describe?: (args: undefined) => string;
    execute: (
      args: undefined,
      ctx: CommandContext,
    ) => TResult | Promise<TResult>;
  },
): CommandSpec<undefined, TResult>;
export function defineCommand(spec: CommandSpec): CommandSpec {
  return spec;
}

/** A command as callers see it: what it is, how to call it, and where it runs. */
export type CommandSummary = CommandMeta & {
  /** JSON Schema of the argument object. */
  args?: Record<string, unknown>;
  runs: CommandRuns;
  /** The part of Riocomposer that provides it. */
  owner?: string;
};

export const argsJsonSchema = (schema: z.ZodType): Record<string, unknown> => {
  const { $schema: _, ...json } = z.toJSONSchema(schema, {
    io: "input",
    unrepresentable: "any",
  }) as Record<string, unknown>;
  return json;
};

export const summarize = (
  spec: CommandSpec,
  runs: CommandRuns,
  owner?: string,
): CommandSummary => ({
  id: spec.id,
  title: spec.title,
  category: spec.category,
  description: spec.description,
  hidden: spec.hidden,
  approval: spec.approval,
  args: spec.args ? argsJsonSchema(spec.args) : undefined,
  runs,
  owner,
});

export class CommandNotFoundError extends Error {
  constructor(readonly commandId: string) {
    super(`No command ${commandId}.`);
  }
}

export class CommandArgsError extends Error {
  constructor(
    readonly commandId: string,
    readonly issues: string,
  ) {
    super(`Wrong arguments for ${commandId}:\n${issues}`);
  }
}

/** Checks a call's arguments against the command's schema; none given counts as `{}`. */
export const parseArgs = <TArgs>(spec: CommandSpec<TArgs>, raw: unknown) => {
  if (!spec.args) return raw as TArgs;
  const result = spec.args.safeParse(raw ?? {});
  if (!result.success)
    throw new CommandArgsError(spec.id, z.prettifyError(result.error));
  return result.data;
};

/** What a command will do with these arguments, in a sentence; its title when it cannot say. */
export const describeCall = (spec: CommandSpec, args: unknown): string => {
  try {
    return spec.describe?.(args) ?? spec.title;
  } catch {
    return spec.title;
  }
};

export const commandLabel = (command: CommandMeta): string =>
  command.category ? `${command.category}: ${command.title}` : command.title;
