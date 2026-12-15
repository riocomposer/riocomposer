/**
 * A view's starting widgets, as plain JSON (so it works in code and in
 * `settings.json`). Either one widget, or a split of further templates.
 */
export type ViewLayoutTemplate =
  | { widget: string; state?: unknown; title?: string }
  | {
      split: "row" | "column";
      children: ViewLayoutTemplate[];
      /** Relative sizes of the children; equal when omitted. */
      sizes?: number[];
    };

/** Where a view sits in the left bar. */
export type ViewPosition = "top" | "bottom";

/** What `settings.json` can change about a view: how it is presented, never what it is made of. */
export type ViewOverride = {
  title?: string;
  icon?: string;
  description?: string;
  position?: ViewPosition;
  /** Instructions added to the agent's system prompt while this view is showing. */
  agentPrompt?: string;
};

/** The `views` block of `~/.riocomposer/settings.json`: the user's final say over the left bar. */
export type ViewsSettings = {
  /** View ids in the order they appear; views not listed follow in their default order. */
  order?: string[];
  /** View ids hidden from the left bar. */
  hidden?: string[];
  overrides?: Record<string, ViewOverride>;
};
