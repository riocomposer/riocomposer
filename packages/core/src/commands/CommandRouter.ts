import {
  type Caller,
  CODE,
  type CommandContext,
  CommandNotFoundError,
  type CommandSpec,
  type CommandSummary,
  describeCall,
  parseArgs,
  summarize,
} from "./command";
import type { Disposable } from "./disposable";

/** One line of an approval card. */
export type ApprovalItem = { title: string; detail?: string; why?: string };

export type ApprovalRequest = {
  title: string;
  items: ApprovalItem[];
  /** Whether each item can be ticked on its own (a proposal) or the card is all or nothing. */
  selectable: boolean;
  caller: Caller;
};

/** The workbench, as the router reaches it: its own commands and the approval card. */
export type UiEndpoint = {
  /** The UI's own commands, not the host commands it mirrors. */
  list(): Promise<CommandSummary[]>;
  run(id: string, args: unknown, caller: Caller): Promise<unknown>;
  describe(id: string, args: unknown): Promise<string>;
  /** Shows the card; resolves with the indexes of the items the person accepted. */
  approve(request: ApprovalRequest): Promise<number[]>;
};

export type ProposedAction = { command: string; args?: unknown; why?: string };

export type ProposalOutcome = {
  command: string;
  status: "done" | "declined" | "failed";
  result?: unknown;
  error?: string;
};

export const DECLINED = "The user declined, so nothing was changed.";

const MAX_DETAIL = 600;

const detailOf = (args: unknown) => {
  if (args === undefined || args === null) return undefined;
  const json = JSON.stringify(args, null, 1);
  if (json === "{}") return undefined;
  return json.length > MAX_DETAIL ? `${json.slice(0, MAX_DETAIL)}…` : json;
};

type HostEntry = { spec: CommandSpec; owner: string };

/**
 * Every command, one way in (ADR 0030). Host commands run here; UI commands
 * run in the workbench, reached through its endpoint. Arguments are checked,
 * and an agent is asked to approve before a command marked `approval: "agent"`
 * runs: here, for every agent, wherever the command runs.
 */
export class CommandRouter {
  private readonly host = new Map<string, HostEntry[]>();
  private ui: UiEndpoint | undefined;
  private readonly listeners = new Set<() => void>();

  /** A host command; registering an id again shadows it until disposed. */
  register(spec: CommandSpec, owner: string): Disposable {
    const entry: HostEntry = { spec, owner };
    const stack = this.host.get(spec.id) ?? [];
    stack.push(entry);
    this.host.set(spec.id, stack);
    this.changed();
    return {
      dispose: () => {
        const current = this.host.get(spec.id);
        if (!current) return;
        const index = current.lastIndexOf(entry);
        if (index >= 0) current.splice(index, 1);
        if (current.length === 0) this.host.delete(spec.id);
        this.changed();
      },
    };
  }

  /** Connects the workbench, or disconnects it (no window: UI commands and approvals are unavailable). */
  setUi(endpoint: UiEndpoint | undefined): void {
    this.ui = endpoint;
  }

  /** Called when host commands come or go, so the workbench can mirror them. */
  onDidChange(listener: () => void): Disposable {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  hostCommands(): CommandSummary[] {
    return [...this.host.values()].flatMap((stack) => {
      const top = stack.at(-1);
      return top ? [summarize(top.spec, "host", top.owner)] : [];
    });
  }

  /** Every command: the host's and the workbench's (a host command wins a clash). */
  async list(): Promise<CommandSummary[]> {
    const host = this.hostCommands();
    const ids = new Set(host.map((c) => c.id));
    const ui = this.ui ? await this.ui.list().catch(() => []) : [];
    return [...host, ...ui.filter((c) => !ids.has(c.id))];
  }

  async run(id: string, args: unknown, caller: Caller): Promise<unknown> {
    const entry = this.host.get(id)?.at(-1);
    if (entry) {
      const parsed = parseArgs(entry.spec, args);
      if (caller.kind === "agent" && entry.spec.approval === "agent") {
        const yes = await this.ask(caller, entry.spec.title, [
          this.item(describeCall(entry.spec, parsed), entry.spec.title, args),
        ]);
        if (!yes) return DECLINED;
      }
      return entry.spec.execute(parsed, this.context(caller));
    }
    const ui = this.ui;
    if (!ui) throw new CommandNotFoundError(id);
    if (caller.kind === "agent") {
      const summary = (await ui.list()).find((c) => c.id === id);
      if (!summary) throw new CommandNotFoundError(id);
      if (summary.approval === "agent") {
        const sentence = await ui.describe(id, args);
        const yes = await this.ask(caller, summary.title, [
          this.item(sentence, summary.title, args),
        ]);
        if (!yes) return DECLINED;
      }
    }
    return ui.run(id, args, caller);
  }

  /**
   * Several changes on one card, each to be ticked: only commands that ask for
   * approval can be proposed. The accepted ones run in order, and each one's
   * outcome is returned.
   */
  async propose(
    title: string,
    actions: ProposedAction[],
    caller: Caller,
  ): Promise<ProposalOutcome[]> {
    if (actions.length === 0) throw new Error("Nothing was proposed.");
    const all = await this.list();
    const items = await Promise.all(
      actions.map(async (action) => {
        const summary = all.find((c) => c.id === action.command);
        if (!summary) throw new CommandNotFoundError(action.command);
        if (summary.approval !== "agent")
          throw new Error(
            `${action.command} does not need approval: run it instead of proposing it.`,
          );
        const host = this.host.get(action.command)?.at(-1);
        const sentence = host
          ? describeCall(host.spec, action.args)
          : await this.ui?.describe(action.command, action.args);
        return {
          ...this.item(sentence ?? summary.title, summary.title, action.args),
          why: action.why,
        };
      }),
    );
    const accepted = new Set(
      await this.approve({ title, items, selectable: true, caller }),
    );
    const outcomes: ProposalOutcome[] = [];
    for (const [index, action] of actions.entries()) {
      if (!accepted.has(index)) {
        outcomes.push({ command: action.command, status: "declined" });
        continue;
      }
      try {
        outcomes.push({
          command: action.command,
          status: "done",
          // Approved just now, so it runs as the code acting on that yes.
          result: await this.run(action.command, action.args, CODE),
        });
      } catch (error) {
        outcomes.push({
          command: action.command,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    return outcomes;
  }

  private context(caller: Caller): CommandContext {
    return {
      caller,
      commands: {
        execute: (id, args) => this.run(id, args, CODE) as never,
      },
    };
  }

  private item(sentence: string, title: string, args: unknown): ApprovalItem {
    // A multi-line description carries its own review detail (e.g. a file diff).
    const newline = sentence.indexOf("\n");
    if (newline > 0)
      return {
        title: sentence.slice(0, newline),
        detail: sentence.slice(newline + 1),
      };
    const detail = detailOf(args);
    return {
      title: sentence,
      detail: detail && sentence === title ? detail : undefined,
    };
  }

  private async ask(caller: Caller, title: string, items: ApprovalItem[]) {
    const accepted = await this.approve({
      title,
      items,
      selectable: false,
      caller,
    });
    return accepted.length > 0;
  }

  private approve(request: ApprovalRequest): Promise<number[]> {
    if (!this.ui)
      throw new Error(
        "This command needs the user's approval, and no Riocomposer window is open to ask.",
      );
    return this.ui.approve(request);
  }

  private changed(): void {
    for (const listener of this.listeners) listener();
  }
}
