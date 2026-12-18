import { commandLabel } from "@riocomposer/ui";
import type { BlockBounds, CommandSummary } from "../common/host-contract";
import type { IdleResult, WhenIdleOptions } from "./workbench/ActivityTracker";
import { runAsAgent } from "./workbench/agentCommands";
import type { Workbench } from "./workbench/Workbench";

/** A part of the window (`left`, `center`, `bottom`, `right`) or the tab showing a widget. */
export type ScreenArea = { part?: string; widget?: string };

/** Where a part or widget is on screen, in CSS pixels of the window; undefined when it is not shown. */
export const areaBounds = (area: ScreenArea): BlockBounds | undefined => {
  const selector = area.widget
    ? `[data-widget-id="${CSS.escape(area.widget)}"]:not(.hidden)`
    : area.part
      ? `[data-part="${CSS.escape(area.part)}"]`
      : undefined;
  const element = selector ? document.querySelector(selector) : undefined;
  if (!element) return undefined;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return undefined;
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
};

export const commandSummaries = (workbench: Workbench): CommandSummary[] =>
  workbench.commands.getAll().map((c) => ({
    id: c.id,
    title: commandLabel(c),
    category: c.category,
    description: c.description,
    args: c.args,
    owner: workbench.commandOwners.get(c.id),
    approval: c.approval === "agent" || undefined,
  }));

/**
 * `window.__rio`: what Claude Code's rio-dev tools and the end-to-end tests
 * reach through the debugging port, next to clicking and typing (ADR 0029).
 * Commands run as a person runs them (no approval card) unless `asAgent`.
 */
export type RioAutomation = {
  version: 1;
  commands(): CommandSummary[];
  run(id: string, args?: unknown, options?: { asAgent?: boolean }): unknown;
  whenIdle(options?: WhenIdleOptions): Promise<IdleResult>;
  busy(): string[];
  bounds(area: ScreenArea): BlockBounds | undefined;
};

declare global {
  interface Window {
    __rio?: RioAutomation;
  }
}

/** Results cross the debugging port as JSON. */
const plain = (value: unknown): unknown =>
  value === undefined ? undefined : JSON.parse(JSON.stringify(value));

export const installAutomation = (workbench: Workbench): void => {
  window.__rio = {
    version: 1,
    commands: () => commandSummaries(workbench),
    run: async (id, args, options) =>
      plain(
        options?.asAgent
          ? await runAsAgent(workbench, id, args)
          : await workbench.commands.execute(id, args),
      ),
    whenIdle: (options) => workbench.activity.whenIdle(options),
    busy: () => workbench.activity.busy(),
    bounds: areaBounds,
  };
};
