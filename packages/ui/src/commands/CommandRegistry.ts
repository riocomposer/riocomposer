import { type Disposable, toDisposable } from "../lifecycle/disposable";
import { Emitter } from "../lifecycle/emitter";
import type { IconComponent } from "../menu/types";

export type CommandDefinition<TArgs = any, TResult = unknown> = {
  /** Namespaced id, e.g. `layout.splitRight` or `jira.refresh`. */
  id: string;
  title: string;
  /** Shown before the title in the palette, e.g. "Layout: Split Right". */
  category?: string;
  description?: string;
  /**
   * JSON Schema of the argument object. It is how a caller that cannot see the
   * UI (the agent) learns how to call the command, so give every command that
   * takes arguments one.
   */
  args?: Record<string, unknown>;
  icon?: IconComponent;
  /** Hidden commands are executable but not listed in the palette. */
  hidden?: boolean;
  /**
   * "agent": when the agent runs this command it first asks the user to approve,
   * and nothing happens without a yes. A person who clicks a button or uses the
   * palette is not asked, because the click is the approval. Mark every command
   * that changes the user's data or starts work in the world.
   */
  approval?: "agent";
  /** What running it with these arguments will do, in a sentence the user can approve. */
  describe?: (args: TArgs) => string;
  execute: (args: TArgs) => TResult | Promise<TResult>;
};

export class CommandNotFoundError extends Error {
  constructor(readonly commandId: string) {
    super(`Command not found: ${commandId}`);
  }
}

export class CommandRegistry {
  private commands = new Map<string, CommandDefinition[]>();
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  /**
   * Registering an id that already exists shadows the previous definition
   * until the new one is disposed, so extensions can override built-ins.
   */
  register<TArgs, TResult>(
    command: CommandDefinition<TArgs, TResult>,
  ): Disposable {
    const stack = this.commands.get(command.id) ?? [];
    stack.push(command as CommandDefinition);
    this.commands.set(command.id, stack);
    this.changed.fire();

    return toDisposable(() => {
      const current = this.commands.get(command.id);
      if (!current) return;
      const index = current.lastIndexOf(command as CommandDefinition);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.commands.delete(command.id);
      this.changed.fire();
    });
  }

  get(id: string): CommandDefinition | undefined {
    return this.commands.get(id)?.at(-1);
  }

  has(id: string): boolean {
    return this.commands.has(id);
  }

  getAll(): CommandDefinition[] {
    return [...this.commands.values()]
      .map((stack) => stack.at(-1))
      .filter((command): command is CommandDefinition => Boolean(command));
  }

  async execute<TResult = unknown>(
    id: string,
    args?: unknown,
  ): Promise<TResult> {
    const command = this.get(id);
    if (!command) throw new CommandNotFoundError(id);
    return (await command.execute(args)) as TResult;
  }
}

export const commandLabel = (command: CommandDefinition): string =>
  command.category ? `${command.category}: ${command.title}` : command.title;
