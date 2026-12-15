import { describe, expect, it, vi } from "vitest";
import { AgentPanelState, type PanelStorage } from "./AgentPanelState";

const memory = (initial?: string): PanelStorage & { value?: string } => {
  const store: PanelStorage & { value?: string } = {
    value: initial,
    getItem: () => store.value ?? null,
    setItem: (_key, value) => {
      store.value = value;
    },
  };
  return store;
};

const panel = (storage?: PanelStorage) =>
  new AgentPanelState(storage, () => 800);

describe("AgentPanelState", () => {
  it("starts open at a sensible width when nothing was remembered", () => {
    expect(panel(memory()).get()).toEqual({
      open: true,
      width: 420,
      focusTick: 0,
    });
  });

  it("remembers whether it is open and how wide, between sessions", () => {
    const storage = memory();
    const first = panel(storage);
    first.setOpen(false);
    first.setWidth(500);

    expect(panel(storage).get()).toMatchObject({ open: false, width: 500 });
  });

  it("keeps the width within bounds, even for a remembered value", () => {
    const state = panel(memory());
    state.setWidth(10);
    expect(state.get().width).toBe(320);
    state.setWidth(5000);
    expect(state.get().width).toBe(800);
    expect(
      panel(memory(JSON.stringify({ open: true, width: 99999 }))).get().width,
    ).toBe(800);
  });

  it("opens and asks for focus, announcing every change", () => {
    const state = panel(memory());
    state.setOpen(false);
    const listener = vi.fn();
    state.onDidChange(listener);

    state.focus();

    expect(state.get()).toMatchObject({ open: true, focusTick: 1 });
    state.toggle();
    expect(state.get().open).toBe(false);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("works without storage, and ignores corrupt storage", () => {
    expect(panel(undefined).get().open).toBe(true);
    expect(panel(memory("{not json")).get()).toMatchObject({
      open: true,
      width: 420,
    });
    const broken: PanelStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error("quota");
      },
    };
    expect(() => panel(broken).setWidth(400)).not.toThrow();
  });
});
