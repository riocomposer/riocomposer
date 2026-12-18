import type { ProposedAction } from "@riocomposer/core";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import { GATEWAY_TEXT, type Gateway } from "../commands/gateway";

const object = (
  properties: Record<string, unknown>,
  required: string[] = [],
) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

/**
 * The in-app agent's way into Riocomposer: the command gateway (ADR 0030).
 * Everything else, screenshots and looking at frames included, is a command.
 */
export const createRiocomposerTools = (
  gateway: Gateway,
): AgentToolDefinition[] => [
  {
    name: "riocomposer_list_commands",
    label: "List commands",
    description: GATEWAY_TEXT.list,
    parameters: object({
      filter: { type: "string", description: "Only commands containing this." },
    }),
    execute: async ({ filter }: { filter?: string }) => gateway.list(filter),
  },
  {
    name: "riocomposer_run_command",
    label: "Run command",
    description: GATEWAY_TEXT.run,
    parameters: object(
      {
        id: { type: "string" },
        args: { type: "object", description: "The command's arguments." },
      },
      ["id"],
    ),
    execute: async ({ id, args }: { id: string; args?: unknown }) =>
      gateway.run(id, args),
  },
  {
    name: "riocomposer_propose",
    label: "Propose changes",
    description: GATEWAY_TEXT.propose,
    parameters: object(
      {
        title: {
          type: "string",
          description:
            "What the proposal is, e.g. 'Rename the Home view and hide Prompts'.",
        },
        actions: {
          type: "array",
          items: object(
            {
              command: { type: "string" },
              args: { type: "object" },
              why: { type: "string", description: "One sentence." },
            },
            ["command"],
          ),
        },
      },
      ["title", "actions"],
    ),
    execute: async ({
      title,
      actions,
    }: {
      title: string;
      actions: ProposedAction[];
    }) => gateway.propose(title, actions),
  },
];
