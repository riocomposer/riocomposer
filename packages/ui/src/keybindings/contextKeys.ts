import { Emitter } from "../lifecycle/emitter";

export type ContextKeyValue = string | number | boolean | undefined;

/**
 * Global key/value bag describing UI state (e.g. which widget is focused).
 * `when` clauses on keybindings are evaluated against it.
 */
export class ContextKeyService {
  private values = new Map<string, ContextKeyValue>();
  private readonly changed = new Emitter<string>();
  readonly onDidChange = this.changed.event;

  set(key: string, value: ContextKeyValue): void {
    if (this.values.get(key) === value) return;
    if (value === undefined) {
      this.values.delete(key);
    } else {
      this.values.set(key, value);
    }
    this.changed.fire(key);
  }

  get(key: string): ContextKeyValue {
    return this.values.get(key);
  }

  snapshot(): Record<string, ContextKeyValue> {
    return Object.fromEntries(this.values);
  }
}

/**
 * Evaluates a small `when` expression language:
 *   `key`, `!key`, `key == value`, `key != value`, joined by `&&` and `||`
 *   (`&&` binds tighter). Values are compared as strings.
 */
export const evaluateWhen = (
  expression: string | undefined,
  lookup: (key: string) => ContextKeyValue,
): boolean => {
  if (!expression?.trim()) return true;
  return expression
    .split("||")
    .some((conjunction) =>
      conjunction
        .split("&&")
        .every((term) => evaluateTerm(term.trim(), lookup)),
    );
};

const evaluateTerm = (
  term: string,
  lookup: (key: string) => ContextKeyValue,
): boolean => {
  const comparison = /^([\w.-]+)\s*(==|!=)\s*(.+)$/.exec(term);
  if (comparison) {
    const [, key = "", operator, rawValue = ""] = comparison;
    const expected = rawValue.trim().replace(/^['"]|['"]$/g, "");
    const actual = lookup(key);
    const equal = actual !== undefined && String(actual) === expected;
    return operator === "==" ? equal : !equal;
  }
  if (term.startsWith("!")) return !lookup(term.slice(1).trim());
  return Boolean(lookup(term));
};
