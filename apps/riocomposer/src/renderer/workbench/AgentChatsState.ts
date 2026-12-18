import type { AgentChatTab } from "@riocomposer/sdk";
import { Emitter } from "@riocomposer/ui";
import { MAIN_CHAT } from "../../common/agentChats";

/** The widget keeps its identity when its conversation changes. */
export class AgentChatsState {
  private tab: AgentChatTab = { id: MAIN_CHAT, title: "Chat", running: false };
  private initialMessage?: string;
  private opening = false;
  private version = 0;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly newSession: () => Promise<void>) {}

  getVersion() {
    return this.version;
  }
  list() {
    return [this.tab];
  }
  activeId() {
    return MAIN_CHAT;
  }

  async open(message?: string, onReady?: () => void) {
    if (this.opening || this.tab.running)
      throw new Error(
        "Wait for the current request to finish or stop it before starting a session.",
      );
    this.opening = true;
    try {
      await this.newSession();
      onReady?.();
      this.initialMessage = message;
      this.bump();
      return MAIN_CHAT;
    } finally {
      this.opening = false;
    }
  }

  takeInitialMessage(id: string) {
    if (id !== MAIN_CHAT) return;
    const message = this.initialMessage;
    this.initialMessage = undefined;
    return message;
  }

  setRunning(id: string, running: boolean) {
    if (id !== MAIN_CHAT || this.tab.running === running) return;
    this.tab = { ...this.tab, running };
    this.bump();
  }

  private bump() {
    this.version++;
    this.changed.fire();
  }
}
