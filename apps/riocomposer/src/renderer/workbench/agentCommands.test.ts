import { CommandRegistry } from "@riocomposer/ui";
import { describe, expect, it } from "vitest";
import { ApprovalService } from "./ApprovalService";
import { proposeActions, runAsAgent } from "./agentCommands";
import type { Workbench } from "./Workbench";

const setup = () => {
  const commands = new CommandRegistry();
  const approvals = new ApprovalService();
  const ran: string[] = [];
  commands.register({
    id: "kb.write",
    title: "Write",
    approval: "agent",
    describe: (a: { path: string }) => `Create ${a.path}`,
    execute: (a: { path: string }) => {
      ran.push(a.path);
      return { path: a.path };
    },
  });
  commands.register({
    id: "kb.read",
    title: "Read",
    execute: () => "text",
  });
  const workbench = { commands, approvals } as unknown as Workbench;
  return { workbench, approvals, ran, commands };
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("runAsAgent", () => {
  it("runs commands without approval at once", async () => {
    const { workbench, approvals } = setup();
    expect(await runAsAgent(workbench, "kb.read", {})).toBe("text");
    expect(approvals.list()).toEqual([]);
  });

  it("waits for OK before a gated command runs", async () => {
    const { workbench, approvals, ran } = setup();
    const result = runAsAgent(workbench, "kb.write", { path: "A.md" });
    await flush();
    expect(ran).toEqual([]);
    const [request] = approvals.list();
    expect(request?.items[0]?.title).toBe("Create A.md");
    approvals.resolve(request?.id ?? "", [0]);
    expect(await result).toEqual({ path: "A.md" });
    expect(ran).toEqual(["A.md"]);
  });

  it("does nothing on Cancel or when cancelled by the user moving on", async () => {
    const { workbench, approvals, ran } = setup();
    const first = runAsAgent(workbench, "kb.write", { path: "A.md" });
    await flush();
    approvals.resolve(approvals.list()[0]?.id ?? "", []);
    expect(await first).toContain("declined");
    const second = runAsAgent(workbench, "kb.write", { path: "B.md" });
    await flush();
    approvals.cancelAll();
    expect(await second).toContain("declined");
    expect(ran).toEqual([]);
  });
});

describe("proposeActions", () => {
  it("runs only the ticked actions and reports each outcome", async () => {
    const { workbench, approvals, ran } = setup();
    const outcomes = proposeActions(workbench, "Add notes", [
      { command: "kb.write", args: { path: "A.md" }, why: "one" },
      { command: "kb.write", args: { path: "B.md" } },
    ]);
    await flush();
    const request = approvals.list()[0];
    expect(request?.selectable).toBe(true);
    approvals.resolve(request?.id ?? "", [1]);
    expect(await outcomes).toEqual([
      { command: "kb.write", status: "declined" },
      { command: "kb.write", status: "done", result: { path: "B.md" } },
    ]);
    expect(ran).toEqual(["B.md"]);
  });

  it("refuses commands that are unknown or need no approval", async () => {
    const { workbench } = setup();
    await expect(
      proposeActions(workbench, "x", [{ command: "nope" }]),
    ).rejects.toThrow("No command");
    await expect(
      proposeActions(workbench, "x", [{ command: "kb.read" }]),
    ).rejects.toThrow("does not need approval");
    await expect(proposeActions(workbench, "x", [])).rejects.toThrow("Nothing");
  });
});
