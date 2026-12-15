import type { CommandRegistry } from "../commands/CommandRegistry";
import { type Disposable, toDisposable } from "../lifecycle/disposable";
import { Emitter } from "../lifecycle/emitter";
import { type ContextKeyService, evaluateWhen } from "./contextKeys";
import {
  hasCommandModifier,
  type KeyEventLike,
  normalizeEventKey,
  parseChord,
} from "./keyParser";

export type Keybinding = {
  /** e.g. "meta+k", "ctrl+k ctrl+c" (chord). */
  key: string;
  command: string;
  args?: unknown;
  /** e.g. "focusedWidget == riocomposer.chat". Omit for a global binding. */
  when?: string;
};

type RegisteredKeybinding = Keybinding & {
  chord: string[];
  order: number;
};

export type KeyEventTarget = {
  tagName?: string;
  isContentEditable?: boolean;
};

export type KeybindingRegistryOptions = {
  commands: CommandRegistry;
  contextKeys: ContextKeyService;
  chordTimeoutMs?: number;
  onError?: (error: unknown, binding: Keybinding) => void;
};

/**
 * Resolves key presses (including chords) to commands. Bindings registered
 * later win over earlier ones, and bindings with a matching `when` clause
 * win over unconditional ones.
 */
export class KeybindingRegistry {
  private bindings: RegisteredKeybinding[] = [];
  private pending: string[] = [];
  private pendingTimer: ReturnType<typeof setTimeout> | undefined;
  private order = 0;
  private readonly changed = new Emitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly options: KeybindingRegistryOptions) {}

  register(binding: Keybinding): Disposable {
    const registered: RegisteredKeybinding = {
      ...binding,
      chord: parseChord(binding.key),
      order: this.order++,
    };
    this.bindings.push(registered);
    this.changed.fire();
    return toDisposable(() => {
      this.bindings = this.bindings.filter((b) => b !== registered);
      this.changed.fire();
    });
  }

  getAll(): Keybinding[] {
    return this.bindings.map(({ key, command, args, when }) => ({
      key,
      command,
      args,
      when,
    }));
  }

  /** The active binding for a command, for display next to it in menus. */
  lookupKey(commandId: string): string | undefined {
    return this.bindings
      .filter(
        (b) =>
          b.command === commandId &&
          evaluateWhen(b.when, (k) => this.options.contextKeys.get(k)),
      )
      .sort((a, b) => b.order - a.order)[0]?.key;
  }

  /**
   * Returns true when the event was consumed (so the caller should
   * preventDefault). Inside editable targets only bindings with a
   * meta/ctrl modifier fire, so typing is never hijacked.
   */
  handleKeyDown(event: KeyEventLike, target?: KeyEventTarget): boolean {
    if (["Meta", "Control", "Alt", "Shift"].includes(event.key)) return false;

    const press = normalizeEventKey(event);
    const editable = isEditable(target);
    const sequence = [...this.pending, press];

    const candidates = this.bindings.filter(
      (b) =>
        b.chord.length >= sequence.length &&
        sequence.every((p, i) => b.chord[i] === p) &&
        evaluateWhen(b.when, (k) => this.options.contextKeys.get(k)) &&
        (!editable || hasCommandModifier(b.chord[0] ?? "")),
    );

    if (candidates.length === 0) {
      const wasPending = this.pending.length > 0;
      this.resetPending();
      return wasPending;
    }

    const complete = candidates
      .filter((b) => b.chord.length === sequence.length)
      .sort(
        (a, b) =>
          Number(Boolean(b.when)) - Number(Boolean(a.when)) ||
          b.order - a.order,
      )[0];
    const longer = candidates.some((b) => b.chord.length > sequence.length);

    if (complete && !longer) {
      this.resetPending();
      this.run(complete);
      return true;
    }

    this.pending = sequence;
    clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      const fallback = complete;
      this.resetPending();
      if (fallback) this.run(fallback);
    }, this.options.chordTimeoutMs ?? 1000);
    return true;
  }

  private run(binding: RegisteredKeybinding): void {
    this.options.commands
      .execute(binding.command, binding.args)
      .catch((error) => this.options.onError?.(error, binding));
  }

  private resetPending(): void {
    this.pending = [];
    clearTimeout(this.pendingTimer);
    this.pendingTimer = undefined;
  }
}

const isEditable = (target: KeyEventTarget | undefined): boolean => {
  if (!target) return false;
  const tag = target.tagName?.toLowerCase();
  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    Boolean(target.isContentEditable)
  );
};
