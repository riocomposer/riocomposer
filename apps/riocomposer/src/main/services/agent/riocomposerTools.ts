import type { ProposedAction } from "@riocomposer/core";
import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import { z } from "zod";
import * as file from "../../../common/fileTools";
import { GATEWAY_TEXT, type Gateway } from "../commands/gateway";

const fileTools = (gateway: Gateway): AgentToolDefinition[] => {
  const tool = <S extends z.ZodObject>(
    name: string,
    description: string,
    schema: S,
    execute: (args: z.output<S>) => ReturnType<Gateway["run"]>,
  ): AgentToolDefinition => ({
    name,
    description,
    parameters: z.toJSONSchema(schema),
    execute,
  });
  const apply = async (changes?: unknown[]) => {
    const prepared = await gateway.run(
      changes ? "rio.prepareFiles" : "rio.prepareUndoFiles",
      changes ? { changes } : {},
    );
    if (prepared.isError) return prepared;
    return gateway.run("rio.applyFiles", { id: prepared.text });
  };
  return [
    tool(
      "list_files",
      "List workspace files recursively. Paths are workspace-relative.",
      file.list,
      (args) => gateway.run("rio.listFiles", args),
    ),
    tool(
      "search_files",
      "Find literal text in workspace files.",
      file.search,
      (args) => gateway.run("rio.searchFiles", args),
    ),
    tool(
      "read_file",
      "Read workspace text and its version. Continue large files at the next character offset.",
      file.read,
      (args) => gateway.run("rio.readFile", args),
    ),
    tool(
      "write_file",
      "Create or replace a workspace text file after diff review.",
      file.write,
      (args) => apply([args]),
    ),
    tool(
      "edit_file",
      "Replace one unique exact substring in a workspace file after diff review.",
      file.edit,
      (args) => apply([args]),
    ),
    tool(
      "apply_file_changes",
      "Review and apply related writes and edits together, one change per path. Returns diagnostics.",
      file.batch,
      (args) => apply(args.changes),
    ),
    tool(
      "undo_file_changes",
      "Review and undo the last agent file batch in this workspace, across chats.",
      z.object({}),
      () => apply(),
    ),
  ];
};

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
  ...fileTools(gateway),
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
