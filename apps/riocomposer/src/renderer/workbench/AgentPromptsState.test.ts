import { describe, expect, it } from "vitest";
import { splitPrompts, withPrompts } from "../../common/agentPrompts";
import { AgentPromptsState } from "./AgentPromptsState";

const TEMPLATES: Record<string, { system: boolean; text: string }> = {
  base: { system: true, text: "BASE" },
  view: { system: true, text: "VIEW" },
  note: { system: false, text: "note {{x}}" },
  other: { system: false, text: "other" },
};

const make = () => {
  let view = "work";
  const state = new AgentPromptsState(() => [view], {
    isSystem: (id) => TEMPLATES[id]?.system ?? false,
    render: async (id, values = {}) =>
      (TEMPLATES[id]?.text ?? "").replace(/\{\{x\}\}/g, values.x ?? ""),
  });
  return { state, go: (next: string) => (view = next) };
};

const chip = (
  id: string,
  label: string,
  removable: boolean,
  system = false,
) => ({
  id,
  label,
  removable,
  placement: system ? "system" : "message",
});

describe("AgentPromptsState", () => {
  it("replaces what was chosen and lets the user remove it", () => {
    const { state } = make();
    state.attach("c", { id: "a", label: "A", promptId: "note" });
    state.attach("c", { id: "b", label: "B", promptId: "other" });
    expect(state.chips("c")).toEqual([chip("b", "B", true)]);
    state.remove("c", "b");
    expect(state.chips("c")).toEqual([]);
  });

  it("keeps pinned prompts to their view and not removable, with placement from the catalog", () => {
    const { state, go } = make();
    state.pin("kb", { id: "kb", label: "KB", promptId: "view" });
    expect(state.chips("c")).toEqual([]);
    go("kb");
    expect(state.chips("c")).toEqual([chip("kb", "KB", false, true)]);
    state.remove("c", "kb");
    expect(state.chips("c")).toHaveLength(1);
  });

  it("lists the agent's own prompt first in every chat on every view, unremovable, and renders it through the catalog", async () => {
    const { state, go } = make();
    state.show({ id: "base", label: "Riocomposer", promptId: "base" });
    state.attach("c", { id: "a", label: "A", promptId: "other" });
    expect(state.chips("c").map((c) => c.id)).toEqual(["base", "a"]);
    go("elsewhere");
    expect(state.chips("c").map((c) => c.id)).toEqual(["base", "a"]);
    expect(state.chips("other").map((c) => c.id)).toEqual(["base"]);
    expect(await state.read("c", "base")).toBe("BASE");
    expect(await state.read("c", "nope")).toBe("");
  });

  it("computes values when the prompt is used", async () => {
    const { state } = make();
    state.attach("c", {
      id: "a",
      label: "A",
      promptId: "note",
      values: async () => ({ x: "42" }),
    });
    expect(await state.read("c", "a")).toBe("note 42");
  });

  it("does not repeat an unchanged message prompt until the session changes", async () => {
    const { state } = make();
    state.attach("c", { id: "a", label: "A", promptId: "other" });
    const first = await state.prepare("c");
    expect(first.prompts).toHaveLength(1);
    first.commit();
    expect((await state.prepare("c")).prompts).toHaveLength(0);
    state.sessionChanged("c");
    expect((await state.prepare("c")).prompts).toHaveLength(1);
  });

  it("sends system prompts as references every time and never in the message", async () => {
    const { state } = make();
    state.show({ id: "base", label: "Riocomposer", promptId: "base" });
    state.pin("work", { id: "view", label: "View", promptId: "view" });
    state.attach("c", { id: "a", label: "A", promptId: "other" });
    const prepared = await state.prepare("c");
    expect(prepared.prompts.map((p) => p.id)).toEqual(["a"]);
    expect(prepared.system).toEqual([{ promptId: "view", values: {} }]);
    prepared.commit();
    expect((await state.prepare("c")).system).toEqual([
      { promptId: "view", values: {} },
    ]);
  });

  it("keeps what each chat chose and has sent to itself", async () => {
    const { state } = make();
    state.attach("one", { id: "a", label: "A", promptId: "other" });
    state.attach("two", { id: "b", label: "B", promptId: "other" });
    expect(state.chips("one").map((c) => c.id)).toEqual(["a"]);
    expect(state.chips("two").map((c) => c.id)).toEqual(["b"]);
    (await state.prepare("one")).commit();
    expect((await state.prepare("one")).prompts).toHaveLength(0);
    expect((await state.prepare("two")).prompts).toHaveLength(1);
    state.forget("one");
    expect(state.chips("one")).toEqual([]);
  });

  it("folds prompts back out of the message", () => {
    const text = withPrompts("why?", [
      { id: "a", label: 'T "1"', prompt: "body\nmore", placement: "message" },
    ]);
    expect(splitPrompts(text)).toEqual({ text: "why?", labels: ["T '1'"] });
    expect(splitPrompts("plain")).toEqual({ text: "plain", labels: [] });
  });
});
