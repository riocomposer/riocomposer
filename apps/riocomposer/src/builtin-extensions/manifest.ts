/** Built-in extensions. Their ui halves load in the renderer, host halves in main. */
export const BUILTIN_EXTENSIONS = [
  {
    id: "workbench",
    displayName: "Workbench",
    description: "The parts and tabs, palette and core commands",
  },
  {
    id: "rio",
    displayName: "Rio",
    description: "Workspaces, projects and their timelines",
  },
  {
    id: "chat",
    displayName: "Agent Chat",
    description: "Talk to the pi agent",
  },
  {
    id: "prompts",
    displayName: "Prompts",
    description: "Every prompt that shapes the agent, read-only",
  },
  {
    id: "settings",
    displayName: "Settings",
    description: "Theme, keybindings, views and agent setup, in a tab",
  },
] as const;

export type BuiltinExtensionId = (typeof BUILTIN_EXTENSIONS)[number]["id"];
