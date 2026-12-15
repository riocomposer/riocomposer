import type { AgentChatTab } from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";
import { MAIN_CHAT } from "../../common/agentChats";

export type AgentChatsHost = {
  open: (chatId: string, options: { fresh: boolean }) => void;
  close: (chatId: string) => void;
};

/**
 * The tabs of the agent panel. Each is its own conversation in the host, so
 * several can work at once. Tabs are not remembered across restarts: the main
 * one resumes the latest session, the rest are started when asked for.
 */
export class AgentChatsState {
  private tabs: AgentChatTab[] = [
    { id: MAIN_CHAT, title: "Chat", running: false },
  ];
  private active = MAIN_CHAT;
  private counter = 0;
  private readonly initialMessages = new Map<string, string>();
  private version = 0;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly host: AgentChatsHost) {}

  getVersion(): number {
    return this.version;
  }

  list(): AgentChatTab[] {
    return this.tabs;
  }

  activeId(): string {
    return this.active;
  }

  open(title?: string, message?: string): string {
    this.counter++;
    const id = `chat-${Date.now().toString(36)}-${this.counter}`;
    this.tabs = [
      ...this.tabs,
      { id, title: title ?? `Chat ${this.counter + 1}`, running: false },
    ];
    this.active = id;
    if (message) this.initialMessages.set(id, message);
    this.host.open(id, { fresh: true });
    this.bump();
    return id;
  }

  takeInitialMessage(id: string): string | undefined {
    const message = this.initialMessages.get(id);
    this.initialMessages.delete(id);
    return message;
  }

  close(id: string): void {
    if (this.tabs.length <= 1) return;
    const index = this.tabs.findIndex((tab) => tab.id === id);
    if (index === -1) return;
    this.tabs = this.tabs.filter((tab) => tab.id !== id);
    this.initialMessages.delete(id);
    if (this.active === id) {
      this.active = (
        this.tabs[Math.min(index, this.tabs.length - 1)] as AgentChatTab
      ).id;
    }
    this.host.close(id);
    this.bump();
  }

  activate(id: string): void {
    if (this.active === id || !this.tabs.some((tab) => tab.id === id)) return;
    this.active = id;
    this.bump();
  }

  setRunning(id: string, running: boolean): void {
    const tab = this.tabs.find((t) => t.id === id);
    if (!tab || tab.running === running) return;
    this.tabs = this.tabs.map((t) => (t.id === id ? { ...t, running } : t));
    this.bump();
  }

  private bump(): void {
    this.version++;
    this.changed.fire();
  }
}
