import type { AgentToolDefinition } from "@riocomposer/sdk/host";
import type { WebContents } from "electron";
import type {
  CommandSummary,
  ProposedAction,
} from "../../../common/host-contract";
import type { HostServer } from "../../rpc/HostServer";

export type RiocomposerToolsDeps = {
  server: HostServer;
  getWebContents: () => WebContents | undefined;
};

const MAX_RESULT = 20_000;

const object = (
  properties: Record<string, unknown>,
  required: string[] = [],
) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

/** `{ viewId: string (required), index?: number }`: enough for a model to call a command correctly. */
export const describeArgs = (schema: CommandSummary["args"]): string => {
  const properties = (schema?.properties ?? {}) as Record<
    string,
    { type?: string; enum?: unknown[]; description?: string }
  >;
  const required = new Set((schema?.required as string[] | undefined) ?? []);
  const entries = Object.entries(properties);
  if (entries.length === 0) return "no arguments";
  return `{ ${entries
    .map(([name, p]) => {
      const type = p.enum
        ? p.enum.map((v) => JSON.stringify(v)).join("|")
        : (p.type ?? "any");
      return `${name}${required.has(name) ? "" : "?"}: ${type}${p.description ? ` (${p.description})` : ""}`;
    })
    .join(", ")} }`;
};

export const describeCommand = (c: CommandSummary): string =>
  `- ${c.id}: ${c.title}${c.description ? `. ${c.description}` : ""}${c.approval ? " (asks the user to approve first)" : ""} [${describeArgs(c.args)}]`;

/**
 * The agent's way into Riocomposer. Everything Riocomposer can do is a command, so
 * three tools are enough: list the commands (with how to call them), run one,
 * and look at the screen.
 */
export const createRiocomposerTools = (
  deps: RiocomposerToolsDeps,
): AgentToolDefinition[] => {
  const { server } = deps;
  return [
    {
      name: "riocomposer_list_commands",
      label: "List commands",
      description:
        "Lists every command Riocomposer has, with its arguments. Everything you can do in Riocomposer is a command: switching views, loading and analyzing an epic, settling decisions, running tickets, reading the knowledge base, changing the theme. Filter by a word in the id, title or description.",
      parameters: object({
        filter: {
          type: "string",
          description: "Only commands containing this.",
        },
      }),
      execute: async ({ filter }: { filter?: string }) => {
        const needle = filter?.toLowerCase();
        const all = await server.requestRenderer("commands.list");
        const shown = all
          .filter(
            (c) =>
              !needle ||
              `${c.id} ${c.title} ${c.description ?? ""}`
                .toLowerCase()
                .includes(needle),
          )
          .sort((a, b) => a.id.localeCompare(b.id));
        return shown.length > 0
          ? shown.map(describeCommand).join("\n")
          : "No command matches.";
      },
    },
    {
      name: "riocomposer_run_command",
      label: "Run command",
      description:
        "Runs a Riocomposer command by id with an arguments object (see riocomposer_list_commands). Returns the command's result as JSON. Commands that act on the world (settling a decision, starting a run) do it for real: do them when the user asked, not on a guess. Commands listed as asking the user to approve first pause until the user answers; if they decline, nothing happens and you are told so. To suggest several changes at once, use riocomposer_propose.",
      parameters: object(
        {
          id: { type: "string" },
          args: { type: "object", description: "The command's arguments." },
        },
        ["id"],
      ),
      execute: async ({ id, args }: { id: string; args?: unknown }) => {
        try {
          const result = await server.requestRenderer(
            "commands.execute",
            id,
            args,
          );
          if (result === undefined) return `Ran ${id}.`;
          const json = JSON.stringify(result);
          return json.length > MAX_RESULT
            ? `${json.slice(0, MAX_RESULT)}… [cut, ${json.length} characters]`
            : json;
        } catch (error) {
          return {
            text: error instanceof Error ? error.message : String(error),
            isError: true,
          };
        }
      },
    },
    {
      name: "riocomposer_propose",
      label: "Propose changes",
      description:
        "Asks the user to approve one or more changes, as a card with OK and Cancel (and a tick for each item). Use it to suggest changes to the knowledge base or other things that change the user's data: list every change you suggest, each a command from riocomposer_list_commands that is marked as asking for approval, with its arguments and a short reason. The ones the user accepts are run for you, and you get back what happened to each (done, declined or failed). Never describe a change in prose and ask 'shall I?': propose it with this tool. A command with no approval step cannot be proposed.",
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
      }) => {
        try {
          const outcomes = await server.requestRenderer(
            "approvals.propose",
            title,
            actions,
          );
          const json = JSON.stringify(outcomes);
          return json.length > MAX_RESULT
            ? `${json.slice(0, MAX_RESULT)}… [cut]`
            : json;
        } catch (error) {
          return {
            text: error instanceof Error ? error.message : String(error),
            isError: true,
          };
        }
      },
    },
    {
      name: "riocomposer_screenshot",
      label: "Screenshot",
      description:
        "Takes a screenshot of the window, one part of it (left, center, bottom, right) or the tab showing one widget, so you can see what the user sees. It waits for the screen to finish drawing first. Parts and widget ids come from the workbench.getState command.",
      parameters: object({
        part: {
          type: "string",
          enum: ["left", "center", "bottom", "right"],
        },
        widget: {
          type: "string",
          description: "A widget id, e.g. rio.viewport; it must be on screen.",
        },
      }),
      execute: async ({ part, widget }: { part?: string; widget?: string }) => {
        const contents = deps.getWebContents();
        if (!contents) return { text: "No window is open.", isError: true };
        const settled = await server
          .requestRenderer("screen.whenIdle", {
            timeoutMs: 5000,
            ignore: ["agent"],
          })
          .catch(() => undefined);
        const area = widget ? { widget } : part ? { part } : undefined;
        const bounds = area
          ? await server.requestRenderer("screen.bounds", area)
          : undefined;
        const name = widget
          ? `widget ${widget}`
          : part
            ? `the ${part} part`
            : "the window";
        if (area && !bounds)
          return { text: `${name} is not on screen.`, isError: true };
        let image = await contents.capturePage(
          bounds
            ? {
                x: Math.round(bounds.x),
                y: Math.round(bounds.y),
                width: Math.round(bounds.width),
                height: Math.round(bounds.height),
              }
            : undefined,
        );
        if (image.getSize().width > 1400) image = image.resize({ width: 1400 });
        return {
          text: `Screenshot of ${name}.${settled && !settled.idle ? ` The screen was still busy (${settled.busy.join(", ")}).` : ""}`,
          images: [
            { data: image.toPNG().toString("base64"), mimeType: "image/png" },
          ],
        };
      },
    },
  ];
};
