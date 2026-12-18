import type {
  AgentToolDefinition,
  AgentToolResult,
} from "@riocomposer/sdk/host";
import { z } from "zod";

/** A tool's JSON Schema as the Zod shape MCP servers take. */
export const jsonSchemaToShape = (
  schema: unknown,
): Record<string, z.ZodType> => {
  const { properties = {}, required = [] } = (schema ?? {}) as {
    properties?: Record<string, unknown>;
    required?: string[];
  };
  return Object.fromEntries(
    Object.entries(properties).map(([name, property]) => {
      const type = z.fromJSONSchema(property as never);
      return [name, required.includes(name) ? type : type.optional()];
    }),
  );
};

/** What an MCP tool call returns: text and pictures. */
export type McpToolResult = {
  isError?: boolean;
  content: (
    | { type: "text"; text: string }
    | { type: "image"; data: string; mimeType: string }
  )[];
};

/** Runs one of Rio's agent tools for a backend that calls tools over MCP. */
export const runAgentTool = async (
  tool: AgentToolDefinition,
  args: unknown,
): Promise<McpToolResult> => {
  try {
    const raw = await tool.execute(args, {
      signal: new AbortController().signal,
      update: () => {},
    });
    const result: AgentToolResult =
      typeof raw === "string" ? { text: raw } : raw;
    return {
      isError: result.isError,
      content: [
        { type: "text", text: result.text },
        ...(result.images ?? []).map((image) => ({
          type: "image" as const,
          data: image.data,
          mimeType: image.mimeType,
        })),
      ],
    };
  } catch (error) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: error instanceof Error ? error.message : String(error),
        },
      ],
    };
  }
};
