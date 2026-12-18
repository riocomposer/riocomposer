// Main entry point for @riocomposer/core

// Authorization primitives
export { type Actor, createActor, type Policy } from "./authz/actor";
export {
  type ApprovalItem,
  type ApprovalRequest,
  CommandRouter,
  DECLINED,
  type ProposalOutcome,
  type ProposedAction,
  type UiEndpoint,
} from "./commands/CommandRouter";
// Commands: one definition, one router (ADR 0030)
export {
  argsJsonSchema,
  type Caller,
  CODE,
  CommandArgsError,
  type CommandContent,
  type CommandContext,
  type CommandMeta,
  CommandNotFoundError,
  type CommandRuns,
  type CommandSpec,
  type CommandSummary,
  type ContentPart,
  commandLabel,
  content,
  defineCommand,
  describeCall,
  image,
  isCommandContent,
  PERSON,
  parseArgs,
  summarize,
  text,
} from "./commands/command";
export type { Disposable } from "./commands/disposable";
export * from "./schema/empty-schema";
export * from "./schema/error-schema";
export * from "./schema/errors";
export * from "./schema/lookup";
export * from "./schema/relationship-schema";
export * from "./schema/request-schema";
export * from "./schema/schema";
export * from "./schema/schema-builder";
export * from "./schema/search";

// Widget schemas
export * from "./schema/widget-data-schema";
export * from "./schema/widget-request-schema";
