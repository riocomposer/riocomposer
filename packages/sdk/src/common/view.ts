/** What `settings.json` can change about a widget (a view, in VS Code's words): how it is presented, never what it does. */
export type ViewOverride = {
  title?: string;
  icon?: string;
  description?: string;
  /** Instructions added to the agent's system prompt while this widget is showing. */
  agentPrompt?: string;
};

/** The `views` block of `~/.riocomposer/settings.json`, keyed by widget id. */
export type ViewsSettings = {
  /** Widget ids in the order the left bar lists them; others follow. */
  order?: string[];
  /** Widgets never placed on their own (they can still be added by hand). */
  hidden?: string[];
  overrides?: Record<string, ViewOverride>;
};
