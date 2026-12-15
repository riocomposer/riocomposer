import { BUILTIN_PROMPTS } from "./catalog";
import { PromptManager } from "./PromptManager";

/** The one prompt manager. Services import `renderPrompt`; the session exposes the manager to the UI. */
export const prompts = new PromptManager(BUILTIN_PROMPTS);

export const renderPrompt = (id: string, values?: Record<string, string>) =>
  prompts.render(id, values);
