/** What a view's prompt sections are tagged with in the system prompt. */
export const SECTION_PREFIX = "view_";

/** The XML tag a view's section is wrapped in, e.g. `view_knowledge_base`. */
export const sectionTag = (id: string) =>
  `${SECTION_PREFIX}${id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")}`;
