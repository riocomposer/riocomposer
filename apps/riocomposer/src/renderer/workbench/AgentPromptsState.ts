import type { AgentPrompt, PromptValues } from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";
import type { PromptRef, ResolvedPrompt } from "../../common/agentPrompts";

export type PromptChip = {
  id: string;
  label: string;
  /** False for what code pinned to a widget on screen; the user cannot remove it. */
  removable: boolean;
  placement: "message" | "system";
};

const signature = (prompts: ResolvedPrompt[]) =>
  JSON.stringify(prompts.map((a) => [a.id, a.prompt]));

/**
 * What each chat of the agent panel is about. The left side decides it, in
 * code: a widget can have a pinned prompt (the whole knowledge base), shown in
 * every chat while that widget is on screen, and a "chat about it" button opens a
 * chat with one thing attached that the person can remove.
 */
export class AgentPromptsState {
  private readonly pinned = new Map<string, Map<string, AgentPrompt>>();
  private readonly chosen = new Map<string, AgentPrompt>();
  private readonly lastSent = new Map<string, string>();
  private version = 0;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(
    /** The widgets on screen; prompts pinned to any of them are in play. */
    private readonly visibleWidgets: () => string[],
    private readonly catalog: {
      /** Whether a catalogued prompt goes in the system prompt; anything else is put in front of a message. */
      isSystem: (promptId: string) => boolean;
      render: (id: string, values?: Record<string, string>) => Promise<string>;
    },
  ) {}

  getVersion(): number {
    return this.version;
  }

  private readonly shown = new Map<string, AgentPrompt>();

  /** Every prompt in play for a chat, in the order a person reads them: the agent's own, then the ones pinned to widgets on screen, then the chosen one. */
  private active(
    chatId: string,
  ): { prompt: AgentPrompt; removable: boolean }[] {
    const chosen = this.chosen.get(chatId);
    return [
      ...[...this.shown.values()].map((prompt) => ({
        prompt,
        removable: false,
      })),
      ...this.pinnedNow().map((prompt) => ({
        prompt,
        removable: false,
      })),
      ...(chosen ? [{ prompt: chosen, removable: true }] : []),
    ];
  }

  chips(chatId: string): PromptChip[] {
    return this.active(chatId).map(({ prompt, removable }) => ({
      id: prompt.id,
      label: prompt.label,
      removable,
      placement: this.catalog.isSystem(prompt.promptId) ? "system" : "message",
    }));
  }

  private async values(
    values: PromptValues | undefined,
  ): Promise<Record<string, string>> {
    return typeof values === "function" ? await values() : (values ?? {});
  }

  /** The text of one prompt, rendered now by the catalog. */
  async read(chatId: string, id: string): Promise<string> {
    const found = this.active(chatId).find((a) => a.prompt.id === id)?.prompt;
    if (!found) return "";
    return this.catalog.render(found.promptId, await this.values(found.values));
  }

  /**
   * Makes a prompt visible on every view without sending it: for what the
   * agent already has, such as its own base system prompt, so a person can
   * read all of what shapes it.
   */
  show(prompt: AgentPrompt): void {
    this.shown.set(prompt.id, prompt);
    this.bump();
  }

  /** Replaces what was chosen for a chat. */
  attach(chatId: string, prompt: AgentPrompt): void {
    this.chosen.set(chatId, prompt);
    this.bump();
  }

  remove(chatId: string, id: string): void {
    if (this.chosen.get(chatId)?.id !== id) return;
    this.chosen.delete(chatId);
    this.bump();
  }

  /** A chat was closed. */
  forget(chatId: string): void {
    this.chosen.delete(chatId);
    this.lastSent.delete(chatId);
    this.bump();
  }

  pin(widgetId: string, prompt: AgentPrompt): { dispose(): void } {
    const forView = this.pinned.get(widgetId) ?? new Map();
    forView.set(prompt.id, prompt);
    this.pinned.set(widgetId, forView);
    this.bump();
    return {
      dispose: () => {
        if (forView.get(prompt.id) !== prompt) return;
        forView.delete(prompt.id);
        this.bump();
      },
    };
  }

  /** The prompts pinned to the widgets on screen, each once. */
  private pinnedNow(): AgentPrompt[] {
    const byId = new Map<string, AgentPrompt>();
    for (const widget of this.visibleWidgets())
      for (const prompt of this.pinned.get(widget)?.values() ?? [])
        byId.set(prompt.id, prompt);
    return [...byId.values()];
  }

  /** Called when what is on screen changes, so chips re-render. */
  screenChanged(): void {
    this.bump();
  }

  /**
   * What the next message needs. Message prompts go in front of it, and an
   * unchanged set is not repeated because the conversation already holds it; a
   * new session starts over. System prompts are the system prompt's
   * contribution for as long as they are attached, so they are always whole.
   */
  async prepare(chatId: string): Promise<{
    prompts: ResolvedPrompt[];
    system: PromptRef[];
    commit: () => void;
  }> {
    const all = [
      ...this.pinnedNow(),
      ...(this.chosen.has(chatId)
        ? [this.chosen.get(chatId) as AgentPrompt]
        : []),
    ];
    const messages: ResolvedPrompt[] = [];
    const system: PromptRef[] = [];
    for (const a of all) {
      const values = await this.values(a.values);
      if (this.catalog.isSystem(a.promptId)) {
        system.push({ promptId: a.promptId, values });
      } else {
        messages.push({
          id: a.id,
          label: a.label,
          prompt: await this.catalog.render(a.promptId, values),
          placement: "message",
        });
      }
    }
    const current = signature(messages);
    const unchanged = current === this.lastSent.get(chatId);
    return {
      prompts: unchanged || messages.length === 0 ? [] : messages,
      system,
      commit: () => {
        this.lastSent.set(chatId, current);
      },
    };
  }

  /** A chat started a fresh or different conversation, which holds none of it yet. */
  sessionChanged(chatId: string): void {
    this.lastSent.delete(chatId);
  }

  private bump(): void {
    this.version++;
    this.changed.fire();
  }
}
