import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../commands/CommandRegistry";
import { ContextKeyService, evaluateWhen } from "./contextKeys";
import { KeybindingRegistry } from "./KeybindingRegistry";
import { formatKeybinding, normalizeKeyPress } from "./keyParser";

const press = (
  key: string,
  modifiers: Partial<
    Record<"metaKey" | "ctrlKey" | "altKey" | "shiftKey", boolean>
  > = {},
) => ({
  key,
  code: "",
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...modifiers,
});

describe("keyParser", () => {
  it("normalizes aliases and modifier order", () => {
    expect(normalizeKeyPress("Shift+Cmd+P")).toBe("meta+shift+p");
    expect(normalizeKeyPress("ctrl+ArrowUp")).toBe("ctrl+up");
  });

  it("formats for display", () => {
    expect(formatKeybinding("meta+shift+p")).toBe("⌘⇧P");
    expect(formatKeybinding("ctrl+k ctrl+c")).toBe("⌃K ⌃C");
  });
});

describe("evaluateWhen", () => {
  const keys: Record<string, string | boolean> = {
    focusedWidget: "riocomposer.chat",
    agentBusy: true,
  };
  const lookup = (k: string) => keys[k];

  it("handles equality, negation and boolean operators", () => {
    expect(evaluateWhen(undefined, lookup)).toBe(true);
    expect(evaluateWhen("focusedWidget == riocomposer.chat", lookup)).toBe(
      true,
    );
    expect(evaluateWhen("focusedWidget != riocomposer.chat", lookup)).toBe(
      false,
    );
    expect(evaluateWhen("!agentBusy", lookup)).toBe(false);
    expect(
      evaluateWhen("agentBusy && focusedWidget == 'riocomposer.chat'", lookup),
    ).toBe(true);
    expect(evaluateWhen("missing || agentBusy", lookup)).toBe(true);
  });
});

describe("KeybindingRegistry", () => {
  let commands: CommandRegistry;
  let contextKeys: ContextKeyService;
  let registry: KeybindingRegistry;
  let ran: string[];

  beforeEach(() => {
    vi.useFakeTimers();
    commands = new CommandRegistry();
    contextKeys = new ContextKeyService();
    registry = new KeybindingRegistry({ commands, contextKeys });
    ran = [];
    for (const id of ["global", "scoped", "chord", "later"]) {
      commands.register({ id, title: id, execute: () => void ran.push(id) });
    }
  });

  afterEach(() => vi.useRealTimers());

  it("runs a simple binding", async () => {
    registry.register({ key: "meta+k", command: "global" });
    expect(registry.handleKeyDown(press("k", { metaKey: true }))).toBe(true);
    await vi.runAllTimersAsync();
    expect(ran).toEqual(["global"]);
  });

  it("prefers bindings whose when clause matches", async () => {
    registry.register({ key: "meta+enter", command: "global" });
    registry.register({
      key: "meta+enter",
      command: "scoped",
      when: "focusedWidget == riocomposer.chat",
    });

    registry.handleKeyDown(press("Enter", { metaKey: true }));
    contextKeys.set("focusedWidget", "riocomposer.chat");
    registry.handleKeyDown(press("Enter", { metaKey: true }));
    await vi.runAllTimersAsync();
    expect(ran).toEqual(["global", "scoped"]);
  });

  it("lets later registrations override earlier ones until disposed", async () => {
    registry.register({ key: "meta+j", command: "global" });
    const override = registry.register({ key: "meta+j", command: "later" });
    registry.handleKeyDown(press("j", { metaKey: true }));
    override.dispose();
    registry.handleKeyDown(press("j", { metaKey: true }));
    await vi.runAllTimersAsync();
    expect(ran).toEqual(["later", "global"]);
  });

  it("supports chords", async () => {
    registry.register({ key: "ctrl+k ctrl+c", command: "chord" });
    expect(registry.handleKeyDown(press("k", { ctrlKey: true }))).toBe(true);
    expect(ran).toEqual([]);
    expect(registry.handleKeyDown(press("c", { ctrlKey: true }))).toBe(true);
    await vi.runAllTimersAsync();
    expect(ran).toEqual(["chord"]);
  });

  it("does not hijack plain typing in editable targets", () => {
    registry.register({ key: "j", command: "global" });
    registry.register({ key: "meta+k", command: "scoped" });
    const textarea = { tagName: "TEXTAREA" };
    expect(registry.handleKeyDown(press("j"), textarea)).toBe(false);
    expect(
      registry.handleKeyDown(press("k", { metaKey: true }), textarea),
    ).toBe(true);
  });
});

describe("CommandRegistry", () => {
  it("shadows and restores commands with the same id", async () => {
    const commands = new CommandRegistry();
    commands.register({ id: "x", title: "base", execute: () => "base" });
    const override = commands.register({
      id: "x",
      title: "override",
      execute: () => "override",
    });
    expect(await commands.execute("x")).toBe("override");
    override.dispose();
    expect(await commands.execute("x")).toBe("base");
    expect(commands.getAll()).toHaveLength(1);
  });
});
