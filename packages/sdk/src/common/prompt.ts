/** Where a prompt goes and what runs it. */
export type PromptPlacement =
  /** Part of the in-app agent's system prompt while it applies. */
  | "system"
  /** Put in front of the user's next message to the in-app agent. */
  | "message"
  /** The task given to a Claude Code session. */
  | "task"
  /** A piece other prompts are built from. */
  | "fragment";

export type PromptVariable = { name: string; description: string };

/** A prompt as the catalog lists it: read-only. */
export type PromptInfo = {
  id: string;
  title: string;
  description: string;
  /** Where it is used, for grouping in listings, e.g. "Agent", "Analysis". */
  area: string;
  runtime: "in-app" | "claude";
  placement: PromptPlacement;
  variables: PromptVariable[];
  /** The wording, with `{{variable}}` where data is filled in. */
  template: string;
  source: "builtin" | "settings" | "extension";
  /** The extension that registered it, when `source` is "extension". */
  owner?: string;
};

/** What an extension may register. The wording of a prompt always lives in a registered definition. */
export type PromptDefinition = Omit<
  PromptInfo,
  "source" | "owner" | "variables"
> & {
  variables?: PromptVariable[];
};
