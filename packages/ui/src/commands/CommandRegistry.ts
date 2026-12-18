import {
  type Caller,
  CODE,
  type CommandContext,
  type CommandMeta,
  CommandNotFoundError,
  type CommandSpec,
  type CommandSummary,
  describeCall,
  PERSON,
  parseArgs,
  summarize,
} from "@riocomposer/core";
import { type Disposable, toDisposable } from "../lifecycle/disposable";
import { Emitter } from "../lifecycle/emitter";
import type { IconComponent } from "../menu/types";

/** A command that runs in the workbench (ADR 0030): a shared command definition, plus an icon for the palette. */
export type CommandDefinition<TArgs = any, TResult = unknown> = CommandSpec<
  TArgs,
  TResult
> & { icon?: IconComponent };

/** A command as the palette and keybindings see it: one of the workbench's own, or a host command mirrored from the router. */
export type CommandEntry = CommandMeta & {
  icon?: IconComponent;
  runs: "ui" | "host";
};

/** Runs a host command through the router in the main process. */
export type HostRun = (
  id: string,
  args: unknown,
  caller: Caller,
) => Promise<unknown>;

/**
 * The workbench's commands: its own, which run here with their arguments
 * checked, and the host's, mirrored so the palette and keybindings can reach
 * them. Agents never come through here; the router does that (ADR 0030).
 */
export class CommandRegistry {
  private readonly local = new Map<string, CommandDefinition[]>();
  private host = new Map<string, CommandSummary>();
  private runHost: HostRun | undefined;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  /**
   * Registering an id that already exists shadows the previous definition
   * until the new one is disposed, so extensions can override built-ins.
   */
  register<TArgs, TResult>(
    command: CommandDefinition<TArgs, TResult>,
  ): Disposable {
    const stack = this.local.get(command.id) ?? [];
    stack.push(command as CommandDefinition);
    this.local.set(command.id, stack);
    this.changed.fire();

    return toDisposable(() => {
      const current = this.local.get(command.id);
      if (!current) return;
      const index = current.lastIndexOf(command as CommandDefinition);
      if (index >= 0) current.splice(index, 1);
      if (current.length === 0) this.local.delete(command.id);
      this.changed.fire();
    });
  }

  /** The host's commands, as the router lists them, and how to run them. */
  mirrorHost(commands: CommandSummary[], run: HostRun): void {
    this.host = new Map(commands.map((c) => [c.id, c]));
    this.runHost = run;
    this.changed.fire();
  }

  get(id: string): CommandEntry | undefined {
    const host = this.host.get(id);
    if (host) return { ...host, runs: "host" };
    const local = this.local.get(id)?.at(-1);
    return local && { ...local, runs: "ui" };
  }

  has(id: string): boolean {
    return this.host.has(id) || this.local.has(id);
  }

  getAll(): CommandEntry[] {
    const all = new Map<string, CommandEntry>();
    for (const stack of this.local.values()) {
      const top = stack.at(-1);
      if (top) all.set(top.id, { ...top, runs: "ui" });
    }
    for (const host of this.host.values())
      all.set(host.id, { ...host, runs: "host" });
    return [...all.values()];
  }

  /** The workbench's own commands, as the router lists them. */
  localSummaries(): CommandSummary[] {
    return [...this.local.values()].flatMap((stack) => {
      const top = stack.at(-1);
      return top && !this.host.has(top.id) ? [summarize(top, "ui")] : [];
    });
  }

  /** Every command, the host's included, as callers see them. */
  summaries(): CommandSummary[] {
    return [...this.localSummaries(), ...this.host.values()];
  }

  /** What one of the workbench's commands will do with these arguments, for an approval card. */
  describe(id: string, args: unknown): string {
    const command = this.local.get(id)?.at(-1);
    if (!command) throw new CommandNotFoundError(id);
    return describeCall(command, args);
  }

  /** Runs a command for `caller` (a person by default), here or in the host. */
  async execute<TResult = unknown>(
    id: string,
    args?: unknown,
    caller: Caller = PERSON,
  ): Promise<TResult> {
    if (this.host.has(id)) {
      if (!this.runHost) throw new CommandNotFoundError(id);
      return (await this.runHost(id, args, caller)) as TResult;
    }
    const command = this.local.get(id)?.at(-1);
    if (!command) throw new CommandNotFoundError(id);
    const context: CommandContext = {
      caller,
      commands: {
        execute: (next, nextArgs) => this.execute(next, nextArgs, CODE),
      },
    };
    return (await command.execute(
      parseArgs(command, args),
      context,
    )) as TResult;
  }
}
