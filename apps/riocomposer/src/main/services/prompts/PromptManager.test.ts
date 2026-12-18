import { describe, expect, it, vi } from "vitest";
import { BUILTIN_PROMPTS } from "./catalog";
import { PromptManager } from "./PromptManager";

const def = (patch = {}) => ({
  id: "t.one",
  title: "One",
  description: "d",
  area: "Test",
  runtime: "in-app" as const,
  placement: "message" as const,
  variables: [{ name: "name", description: "who" }],
  template: "Hello {{name}}!",
  ...patch,
});

describe("PromptManager", () => {
  it("fills in data and does not scan filled-in data again", () => {
    const manager = new PromptManager([def()]);
    expect(manager.render("t.one", { name: "{{name}}" })).toBe(
      "Hello {{name}}!",
    );
  });

  it("is strict about missing, undeclared and unknown", () => {
    const manager = new PromptManager([def()]);
    expect(() => manager.render("t.one")).toThrow('needs the variable "name"');
    expect(() => manager.render("t.one", { name: "a", extra: "b" })).toThrow(
      'no variable "extra"',
    );
    expect(() => manager.render("nope")).toThrow("no prompt");
    expect(() => new PromptManager([def({ template: "{{other}}" })])).toThrow(
      "without declaring",
    );
    expect(() => new PromptManager([def(), def()])).toThrow("already exists");
  });

  it("lists what is registered, by source, and tells listeners", () => {
    const manager = new PromptManager([def()]);
    const changed = vi.fn();
    manager.onDidChange(changed);
    const remove = manager.register(
      def({ id: "t.ext", template: "x", variables: [] }),
      "extension",
      "me",
    );
    expect(manager.get("t.ext")).toMatchObject({
      source: "extension",
      owner: "me",
    });
    manager.replaceSource("settings", [
      def({ id: "s.one", title: "A", template: "{{braces}}", variables: [] }),
    ]);
    expect(manager.render("s.one")).toBe("{{braces}}");
    remove();
    expect(manager.get("t.ext")).toBeUndefined();
    expect(changed).toHaveBeenCalledTimes(3);
    expect(manager.list().map((p) => p.id)).toEqual(["s.one", "t.one"]);
  });
});

describe("the built-in catalog", () => {
  it("is consistent: unique ids, every placeholder declared, every variable used", () => {
    const manager = new PromptManager(BUILTIN_PROMPTS);
    for (const prompt of manager.list()) {
      const used = new Set(
        [...prompt.template.matchAll(/\{\{([a-z_]+)\}\}/g)].map((m) => m[1]),
      );
      expect([...used].sort(), prompt.id).toEqual(
        prompt.variables.map((v) => v.name).sort(),
      );
    }
  });
});
