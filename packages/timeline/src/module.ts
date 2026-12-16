import type { z } from "zod";

export const MODULE_KINDS = [
  "visual",
  "transition",
  "effect",
  "audio",
  "generator",
] as const;
export type ModuleKind = (typeof MODULE_KINDS)[number];

/**
 * What a module file exports by default. The drawing side (canvas, shader,
 * HTML) joins the contract with the compositor in M2.
 */
export type ModuleDefinition<P extends z.ZodObject = z.ZodObject> = {
  kind: ModuleKind;
  title: string;
  description?: string;
  /** The clip's params; their JSON Schema drives validation, the inspector and the agent. */
  params: P;
};

export const defineModule = <P extends z.ZodObject>(
  definition: ModuleDefinition<P>,
): ModuleDefinition<P> => definition;
