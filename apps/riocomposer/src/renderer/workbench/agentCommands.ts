import type { ApprovalItem } from "@riocomposer/sdk";
import type { CommandDefinition } from "@riocomposer/ui";
import type {
  ProposalOutcome,
  ProposedAction,
} from "../../common/host-contract";
import type { Workbench } from "./Workbench";

const MAX_ARGS = 600;
const DECLINED = "The user declined, so nothing was changed.";

const argsText = (args: unknown) => {
  if (args === undefined || args === null) return undefined;
  const json = JSON.stringify(args, null, 1);
  if (json === "{}") return undefined;
  return json.length > MAX_ARGS ? `${json.slice(0, MAX_ARGS)}…` : json;
};

const itemOf = (
  command: CommandDefinition,
  args: unknown,
  why?: string,
): ApprovalItem => {
  let sentence = command.title;
  try {
    sentence = command.describe?.(args ?? {}) ?? command.title;
  } catch {
    // a describe that cannot read odd arguments still shows the title
  }
  const detail = argsText(args);
  return {
    title: sentence,
    detail: detail && sentence === command.title ? detail : undefined,
    why,
  };
};

/**
 * How the agent runs a command. One marked `approval: "agent"` waits for the
 * user's yes; nothing else about the call changes. A person using the same
 * command from a button or the palette never goes through here.
 */
export const runAsAgent = async (
  workbench: Workbench,
  id: string,
  args: unknown,
): Promise<unknown> => {
  const command = workbench.commands.get(id);
  if (command?.approval === "agent") {
    const accepted = await workbench.approvals.request(
      command.title,
      [itemOf(command, args)],
      false,
    );
    if (accepted.length === 0) return DECLINED;
  }
  return workbench.commands.execute(id, args);
};

/**
 * A list of actions for the user to approve, each of which must be a command
 * that asks for approval. The ones they accept run, in order, and each one's
 * outcome goes back to the agent. The agent cannot propose anything that is not
 * a registered, approval-gated command.
 */
export const proposeActions = async (
  workbench: Workbench,
  title: string,
  actions: ProposedAction[],
): Promise<ProposalOutcome[]> => {
  if (actions.length === 0) throw new Error("Nothing was proposed.");
  const commands = actions.map((action) => {
    const command = workbench.commands.get(action.command);
    if (!command) throw new Error(`No command ${action.command}.`);
    if (command.approval !== "agent") {
      throw new Error(
        `${action.command} does not need approval: run it with riocomposer_run_command.`,
      );
    }
    return command;
  });
  const accepted = new Set(
    await workbench.approvals.request(
      title,
      actions.map((action, index) =>
        itemOf(commands[index] as CommandDefinition, action.args, action.why),
      ),
      true,
    ),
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
        result: await workbench.commands.execute(action.command, action.args),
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
};
