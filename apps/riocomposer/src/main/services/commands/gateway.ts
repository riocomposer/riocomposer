import {
  type Caller,
  type CommandRouter,
  type CommandSummary,
  isCommandContent,
  type ProposedAction,
} from "@riocomposer/core";

const MAX_RESULT = 20_000;

/** `{ viewId: string (required), index?: number }`: enough for a model to call a command correctly. */
export const describeArgs = (schema: CommandSummary["args"]): string => {
  const properties = (schema?.properties ?? {}) as Record<
    string,
    { type?: unknown; enum?: unknown[]; description?: string }
  >;
  const required = new Set((schema?.required as string[] | undefined) ?? []);
  const entries = Object.entries(properties);
  if (entries.length === 0) return "no arguments";
  return `{ ${entries
    .map(([name, p]) => {
      const type = p.enum
        ? p.enum.map((v) => JSON.stringify(v)).join("|")
        : Array.isArray(p.type)
          ? p.type.join("|")
          : typeof p.type === "string"
            ? p.type
            : "any";
      return `${name}${required.has(name) ? "" : "?"}: ${type}${p.description ? ` (${p.description})` : ""}`;
    })
    .join(", ")} }`;
};

export const describeCommand = (c: CommandSummary): string =>
  `- ${c.id}: ${c.title}${c.description ? `. ${c.description}` : ""}${c.approval ? " (asks the user to approve first)" : ""} [${describeArgs(c.args)}]`;

/** What an agent gets back from a command: its text parts and pictures, or the result as JSON. */
export type GatewayResult = {
  text: string;
  images: { data: string; mimeType: string }[];
  isError?: boolean;
};

const cut = (json: string) =>
  json.length > MAX_RESULT
    ? `${json.slice(0, MAX_RESULT)}… [cut, ${json.length} characters]`
    : json;

export const toGatewayResult = (id: string, result: unknown): GatewayResult => {
  if (isCommandContent(result)) {
    const texts = result.parts.flatMap((p) =>
      p.type === "text" ? [p.text] : [],
    );
    return {
      text: texts.join("\n") || `Ran ${id}.`,
      images: result.parts.flatMap((p) =>
        p.type === "image" ? [{ data: p.data, mimeType: p.mimeType }] : [],
      ),
    };
  }
  if (result === undefined) return { text: `Ran ${id}.`, images: [] };
  return {
    text: cut(typeof result === "string" ? result : JSON.stringify(result)),
    images: [],
  };
};

const failure = (error: unknown): GatewayResult => ({
  text: error instanceof Error ? error.message : String(error),
  images: [],
  isError: true,
});

/**
 * The three things an agent can do with Rio (ADR 0030), the same for the
 * in-app agent and every MCP client: list the commands, run one, propose
 * several. Everything else is a command.
 */
export const createGateway = (router: CommandRouter, caller: Caller) => ({
  list: async (filter?: string): Promise<string> => {
    const needle = filter?.toLowerCase();
    const shown = (await router.list())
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
  run: async (id: string, args: unknown): Promise<GatewayResult> => {
    try {
      return toGatewayResult(id, await router.run(id, args, caller));
    } catch (error) {
      return failure(error);
    }
  },
  propose: async (
    title: string,
    actions: ProposedAction[],
  ): Promise<GatewayResult> => {
    try {
      const outcomes = await router.propose(title, actions, caller);
      return { text: cut(JSON.stringify(outcomes)), images: [] };
    } catch (error) {
      return failure(error);
    }
  },
});

export type Gateway = ReturnType<typeof createGateway>;

/** Tool descriptions shared by the in-app agent's tools and the MCP endpoint's. */
export const GATEWAY_TEXT = {
  list: "Lists every command Riocomposer has, with its arguments. Everything you can do in Riocomposer is a command: editing timelines, looking at frames (rio.look), screenshots of the window (workbench.screenshot), arranging the window, exporting. Filter by a word in the id, title or description.",
  run: "Runs a Riocomposer command by id with an arguments object (see the command list). Returns its result: text, pictures, or JSON. Commands marked as asking the user to approve first wait until the user answers; if they decline, nothing happens and you are told so. To suggest several changes at once, propose them instead.",
  propose:
    "Asks the user to approve several changes on one card, each with a tick. List every change as a command that asks for approval, with its arguments and a one-sentence reason. The ones the user accepts run, and you get back what happened to each (done, declined or failed). Never describe a change in prose and ask 'shall I?': propose it.",
};
