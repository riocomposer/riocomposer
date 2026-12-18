import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  type ApprovalRequest,
  CommandRouter,
  DECLINED,
  type UiEndpoint,
} from "./CommandRouter";
import {
  type Caller,
  CommandArgsError,
  type CommandSummary,
  content,
  defineCommand,
  image,
  isCommandContent,
  PERSON,
  summarize,
} from "./command";

const AGENT: Caller = { kind: "agent", agent: "test" };

const addMarker = defineCommand({
  id: "timeline.addMarker",
  title: "Add Marker",
  approval: "agent",
  args: z.object({ at: z.number().min(0).describe("Seconds.") }),
  describe: (a) => `Add a marker at ${a.at}s`,
  execute: (a) => ({ added: a.at }),
});

const setup = (answer: number[] = [0]) => {
  const router = new CommandRouter();
  const asked: ApprovalRequest[] = [];
  const ran: { id: string; caller: Caller }[] = [];
  const uiCommands: CommandSummary[] = [
    { id: "rio.editorState", title: "Editor State", runs: "ui" },
    {
      id: "layout.reset",
      title: "Reset Layout",
      runs: "ui",
      approval: "agent",
    },
  ];
  const ui: UiEndpoint = {
    list: async () => uiCommands,
    run: async (id, _args, caller) => {
      ran.push({ id, caller });
      return id === "rio.editorState" ? { time: 2.5 } : "done";
    },
    describe: async (id) => `Do ${id}`,
    approve: async (request) => {
      asked.push(request);
      return answer;
    },
  };
  router.setUi(ui);
  return { router, asked, ran };
};

describe("CommandRouter", () => {
  it("lists host and UI commands, with JSON Schema args", async () => {
    const { router } = setup();
    router.register(addMarker, "rio");
    const all = await router.list();
    expect(all.map((c) => [c.id, c.runs])).toEqual([
      ["timeline.addMarker", "host"],
      ["rio.editorState", "ui"],
      ["layout.reset", "ui"],
    ]);
    expect(all[0]?.args).toMatchObject({
      type: "object",
      properties: { at: { type: "number", minimum: 0 } },
      required: ["at"],
    });
  });

  it("runs a person's call without asking", async () => {
    const { router, asked } = setup();
    router.register(addMarker, "rio");
    expect(await router.run("timeline.addMarker", { at: 1 }, PERSON)).toEqual({
      added: 1,
    });
    expect(asked).toEqual([]);
  });

  it("asks before an agent's call, with the command's own sentence", async () => {
    const { router, asked } = setup([0]);
    router.register(addMarker, "rio");
    expect(await router.run("timeline.addMarker", { at: 3 }, AGENT)).toEqual({
      added: 3,
    });
    expect(asked[0]).toMatchObject({
      title: "Add Marker",
      items: [{ title: "Add a marker at 3s" }],
      selectable: false,
      caller: AGENT,
    });
  });

  it("changes nothing when the person declines", async () => {
    const { router } = setup([]);
    let ran = false;
    router.register(
      defineCommand({
        id: "kb.write",
        title: "Write",
        approval: "agent",
        execute: () => {
          ran = true;
        },
      }),
      "kb",
    );
    expect(await router.run("kb.write", undefined, AGENT)).toBe(DECLINED);
    expect(ran).toBe(false);
  });

  it("asks for UI commands too, and runs them in the UI", async () => {
    const { router, asked, ran } = setup([0]);
    expect(await router.run("layout.reset", {}, AGENT)).toBe("done");
    expect(asked[0]?.items[0]?.title).toBe("Do layout.reset");
    expect(ran).toEqual([{ id: "layout.reset", caller: AGENT }]);
  });

  it("refuses wrong arguments before anything runs", async () => {
    const { router, asked } = setup();
    router.register(addMarker, "rio");
    await expect(
      router.run("timeline.addMarker", { at: -1 }, AGENT),
    ).rejects.toBeInstanceOf(CommandArgsError);
    expect(asked).toEqual([]);
  });

  it("lets a command call another wherever it runs, without asking again", async () => {
    const { router, asked } = setup([0]);
    router.register(
      defineCommand({
        id: "timeline.markHere",
        title: "Mark Here",
        approval: "agent",
        execute: async (_args, ctx) => {
          const { time } = await ctx.commands.execute<{ time: number }>(
            "rio.editorState",
          );
          return ctx.commands.execute("timeline.addMarker", { at: time });
        },
      }),
      "rio",
    );
    router.register(addMarker, "rio");
    expect(await router.run("timeline.markHere", undefined, AGENT)).toEqual({
      added: 2.5,
    });
    expect(asked).toHaveLength(1);
  });

  it("refuses an agent's gated call when no window can ask", async () => {
    const router = new CommandRouter();
    router.register(addMarker, "rio");
    await expect(
      router.run("timeline.addMarker", { at: 1 }, AGENT),
    ).rejects.toThrow(/no Riocomposer window/);
    expect(await router.run("timeline.addMarker", { at: 1 }, PERSON)).toEqual({
      added: 1,
    });
  });

  it("proposes several changes, runs the ticked ones and reports each", async () => {
    const { router, asked } = setup([1]);
    router.register(addMarker, "rio");
    const outcomes = await router.propose(
      "Two markers",
      [
        { command: "timeline.addMarker", args: { at: 1 }, why: "intro" },
        { command: "timeline.addMarker", args: { at: 2 } },
      ],
      AGENT,
    );
    expect(asked[0]?.items.map((i) => i.title)).toEqual([
      "Add a marker at 1s",
      "Add a marker at 2s",
    ]);
    expect(outcomes).toEqual([
      { command: "timeline.addMarker", status: "declined" },
      { command: "timeline.addMarker", status: "done", result: { added: 2 } },
    ]);
  });

  it("will not propose a command that needs no approval", async () => {
    const { router } = setup();
    await expect(
      router.propose("x", [{ command: "rio.editorState" }], AGENT),
    ).rejects.toThrow(/does not need approval/);
  });

  it("shadows a command until the newer one is disposed", async () => {
    const { router } = setup();
    router.register(addMarker, "rio");
    const shadow = router.register(
      defineCommand({
        id: "timeline.addMarker",
        title: "Other",
        execute: () => "other",
      }),
      "ext",
    );
    expect(await router.run("timeline.addMarker", {}, PERSON)).toBe("other");
    shadow.dispose();
    expect(await router.run("timeline.addMarker", { at: 0 }, PERSON)).toEqual({
      added: 0,
    });
  });
});

describe("content", () => {
  it("marks results made of parts", () => {
    const result = content(image("AAAA"));
    expect(isCommandContent(result)).toBe(true);
    expect(isCommandContent({ parts: [] })).toBe(false);
  });

  it("summarizes a command without args", () => {
    expect(
      summarize(
        defineCommand({ id: "a.b", title: "B", execute: () => 1 }),
        "host",
      ).args,
    ).toBeUndefined();
  });
});
