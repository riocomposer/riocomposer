import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { RioApp } from "./RioApp";
import { runScenario } from "./scenario";
import type { Area, Target } from "./targets";
import { copyWorkspace, examplesDir } from "./workspaceCopy";

/**
 * rio-dev: Claude Code's hands and eyes on the running Riocomposer (ADR 0029).
 * The same verbs as a scenario's steps, so a session can be replayed as a test.
 */

const targetShape = z
  .object({
    ref: z.string().describe("A ref from rio_snapshot, e.g. e42."),
    role: z
      .string()
      .describe("An ARIA role: button, tab, slider, textbox, group…"),
    name: z
      .string()
      .describe("The accessible name, exact unless exact is false."),
    text: z.string().describe("Visible text (a substring unless exact)."),
    label: z.string().describe("A form field's label."),
    title: z
      .string()
      .describe("A tooltip (title attribute), e.g. a drag handle's."),
    css: z.string().describe("A CSS selector; the last resort."),
    exact: z.boolean(),
    nth: z.number().int().describe("Which match, from 0, when several match."),
    in: z
      .any()
      .describe(
        'Narrows the search: { "part": "left"|"center"|"bottom"|"right" }, { "widget": "rio.timeline" }, or another target such as { "role": "group", "name": "Track html" }.',
      ),
  })
  .partial()
  .describe(
    'An element, named as a person would: { "role": "button", "name": "title", "in": { "widget": "rio.timeline" } }, { "text": "Trust Workspace" }, or { "ref": "e42" } from the last rio_snapshot.',
  );

const areaShape = z
  .any()
  .describe(
    'A part ({ "part": "center" }), a widget\'s tab ({ "widget": "rio.viewport" }) or a target. Omit for the whole window.',
  );

const modifiers = z
  .array(z.enum(["Shift", "Alt", "Meta", "Control"]))
  .optional()
  .describe("Keys held down during the action.");

const turnShape = z.object({
  text: z.string().optional(),
  tools: z
    .array(
      z.object({
        name: z.string(),
        input: z.record(z.string(), z.unknown()),
      }),
    )
    .optional(),
});

let app: RioApp | undefined;

const need = (): RioApp => {
  if (!app)
    throw new Error(
      "No app. Call rio_launch (a fresh app on a copy of a workspace) or rio_attach (one already running with RIOCOMPOSER_CDP_PORT).",
    );
  return app;
};

const text = (value: unknown) => ({
  content: [
    {
      type: "text" as const,
      text: typeof value === "string" ? value : JSON.stringify(value, null, 1),
    },
  ],
});

const failure = (error: unknown) => ({
  isError: true,
  content: [
    {
      type: "text" as const,
      text: error instanceof Error ? error.message : String(error),
    },
  ],
});

/** After an action: let the screen settle, then say whether it did and what went wrong meanwhile. */
const settled = async (done: string) => {
  const current = need();
  const idle = await current.whenIdle({ timeoutMs: 5000 });
  const errors = current
    .takeLogs({ errorsOnly: true })
    .map((l) => `${l.source} ${l.level}: ${l.text.split("\n")[0]}`);
  return text(
    [
      done,
      idle.idle
        ? `Settled after ${Math.round(idle.waitedMs)} ms.`
        : `Still busy after ${Math.round(idle.waitedMs)} ms: ${idle.busy.join(", ")}.`,
      ...(errors.length ? ["New errors and warnings:", ...errors] : []),
    ].join("\n"),
  );
};

const tool = <Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  description: string,
  shape: Shape,
  run: (args: z.infer<z.ZodObject<Shape>>) => Promise<unknown>,
) =>
  server.registerTool(name, { description, inputSchema: shape }, (async (
    args: z.infer<z.ZodObject<Shape>>,
  ) => {
    try {
      return (await run(args)) as never;
    } catch (error) {
      return failure(error);
    }
  }) as never);

const server = new McpServer({ name: "rio-dev", version: "0.1.0" });

tool(
  server,
  "rio_launch",
  "Starts Riocomposer with a debugging port, a fresh RIOCOMPOSER_HOME and test mode (no animations, fixed 1440×900 window), on a copy of a workspace so nothing you do touches the original. Closes the app this server launched before. Defaults to the examples repository (../riocomposer-examples), copying only `project` when given. Use the built app (run `npm run build` after changes) or dev: true for electron-vite's watch mode (renderer changes hot reload; main changes restart the app and the tools reconnect).",
  {
    workspace: z
      .string()
      .optional()
      .describe("A workspace folder; the examples repository by default."),
    project: z
      .string()
      .optional()
      .describe(
        "A project to select (and the only one copied), e.g. html-clips.",
      ),
    copy: z
      .boolean()
      .optional()
      .describe("Open a copy (default true). false opens the folder itself."),
    trust: z
      .boolean()
      .optional()
      .describe("Trust the workspace so its own modules run."),
    dev: z.boolean().optional(),
    fakeModel: z
      .array(turnShape)
      .optional()
      .describe(
        "Run the agent against a fake model that gives these replies in order (text and tool calls such as riocomposer_run_command); add more with rio_model.",
      ),
  },
  async ({ workspace, project, copy, trust, dev, fakeModel }) => {
    await app?.close();
    app = undefined;
    const source = resolve(workspace ?? examplesDir());
    const opened =
      copy === false
        ? source
        : copyWorkspace(source, { projects: project ? [project] : undefined });
    app = await RioApp.launch({
      workspace: opened,
      dev,
      fakeModel: fakeModel ?? false,
    });
    if (trust) await app.run("rio.trustWorkspace");
    if (project) await app.run("rio.selectProject", { name: project });
    const idle = await app.whenIdle();
    return text({
      launched: true,
      workspace: opened,
      home: app.home,
      port: app.port,
      fakeModel: app.fakeModel?.baseUrl,
      idle: idle.idle,
      next: "rio_snapshot to see the screen as a tree with refs; rio_screenshot to see it.",
    });
  },
);

tool(
  server,
  "rio_attach",
  "Connects to a Riocomposer someone already started with RIOCOMPOSER_CDP_PORT=<port>, such as `RIOCOMPOSER_CDP_PORT=9222 npm run dev`. That app uses its real home and workspace: what you do there is real.",
  { port: z.number().int() },
  async ({ port }) => {
    await app?.close();
    app = await RioApp.attach(port);
    return text(`Attached to the app on port ${port}.`);
  },
);

tool(
  server,
  "rio_snapshot",
  "The screen as an accessibility tree: roles, names, states and a [ref=eN] for each element, to use as { ref } in the next actions (refs change when the screen does). Narrow it with `in` to keep it short.",
  { in: areaShape.optional(), depth: z.number().int().optional() },
  async (args) =>
    text(
      await need().snapshot({
        in: args.in as Area | Target | undefined,
        depth: args.depth,
      }),
    ),
);

tool(
  server,
  "rio_screenshot",
  "A picture of the window, a part, a widget's tab or one element, after the screen has settled.",
  { in: areaShape.optional() },
  async (args) => {
    const png = await need().screenshot({
      in: args.in as Area | Target | undefined,
    });
    return {
      content: [
        {
          type: "image" as const,
          data: png.toString("base64"),
          mimeType: "image/png",
        },
      ],
    };
  },
);

tool(
  server,
  "rio_inspect",
  "Whether an element exists and is visible, how many match, its text and its box on screen.",
  { target: targetShape },
  async ({ target }) => text(await need().inspect(target as Target)),
);

tool(
  server,
  "rio_click",
  "Clicks an element with the real mouse (pointer events and all). Then waits for the screen to settle and reports new errors.",
  {
    target: targetShape,
    button: z.enum(["left", "right", "middle"]).optional(),
    count: z.number().int().optional().describe("2 for a double click."),
    modifiers,
    position: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe("Where in the element, in pixels from its top left."),
  },
  async ({ target, ...options }) => {
    await need().click(target as Target, options);
    return settled("Clicked.");
  },
);

tool(
  server,
  "rio_hover",
  "Moves the mouse over an element (tooltips, hover states).",
  { target: targetShape },
  async ({ target }) => {
    await need().hover(target as Target);
    return settled("Hovering.");
  },
);

tool(
  server,
  "rio_fill",
  "Replaces the text in an input, text area or editor.",
  { target: targetShape, text: z.string() },
  async ({ target, text: value }) => {
    await need().fill(target as Target, value);
    return settled("Filled.");
  },
);

tool(
  server,
  "rio_type",
  "Types text into whatever has the keyboard, key by key.",
  { text: z.string() },
  async ({ text: value }) => {
    await need().type(value);
    return settled("Typed.");
  },
);

tool(
  server,
  "rio_press",
  "Presses a key or chord: Enter, Escape, Delete, ArrowLeft, Meta+B, Shift+Meta+J…",
  { key: z.string() },
  async ({ key }) => {
    await need().press(key);
    return settled(`Pressed ${key}.`);
  },
);

tool(
  server,
  "rio_drag",
  "Presses on an element, moves in small steps and lets go: onto another element (`to`) or by an offset in pixels (`by`). For clips, keyframes, tabs, sashes and the playhead.",
  {
    from: targetShape,
    at: z
      .object({ x: z.number(), y: z.number() })
      .optional()
      .describe(
        "Where to press in `from`, in pixels from its top left; its centre by default.",
      ),
    to: targetShape.optional(),
    by: z.object({ x: z.number(), y: z.number() }).optional(),
    modifiers,
  },
  async ({ from, at, to, by, modifiers: held }) => {
    const destination = to ? (to as Target) : by ? { by } : undefined;
    if (!destination) throw new Error("Give `to` or `by`.");
    await need().drag({ ...(from as Target), at }, destination, {
      modifiers: held,
    });
    return settled("Dragged.");
  },
);

tool(
  server,
  "rio_scroll",
  "Turns the mouse wheel over an element; y > 0 scrolls down. With modifiers for zooming gestures.",
  {
    target: targetShape,
    x: z.number().optional(),
    y: z.number().optional(),
    modifiers,
  },
  async ({ target, x, y, modifiers: held }) => {
    await need().scroll(target as Target, { x, y }, { modifiers: held });
    return settled("Scrolled.");
  },
);

tool(
  server,
  "rio_commands",
  "Lists the app's commands (everything the app can do), with their argument schemas. Filter by a word.",
  { filter: z.string().optional() },
  async ({ filter }) =>
    text(
      (await need().commands(filter)).map((c) => ({
        id: c.id,
        title: c.title,
        description: c.description,
        args: c.args,
        approval: c.approval,
      })),
    ),
);

tool(
  server,
  "rio_run",
  "Runs a command as a person does from the palette (no approval card), or as an agent with asAgent: it goes through the main router, so approval cards appear in the Agent requests panel at the bottom right. Returns its result. Prefer clicking when you are testing the UI; use commands to set up and to read state (rio.editorState, rio.timeline, workbench.getState).",
  {
    command: z.string(),
    args: z.any().optional(),
    asAgent: z.boolean().optional(),
  },
  async ({ command, args, asAgent }) => {
    const result = await need().run(command, args, { asAgent });
    const settledText = (await settled(`Ran ${command}.`)).content[0]?.text;
    return text(
      `${settledText}\nResult: ${JSON.stringify(result, null, 1) ?? "nothing"}`,
    );
  },
);

tool(
  server,
  "rio_wait_idle",
  "Waits until the screen has caught up: no host calls, frames being drawn, playback or agent turns. Says what is still busy if it times out.",
  { timeoutMs: z.number().int().optional() },
  async ({ timeoutMs }) => text(await need().whenIdle({ timeoutMs })),
);

tool(
  server,
  "rio_logs",
  "The renderer's console, uncaught errors and the main process's output since the last call (or all of it).",
  { all: z.boolean().optional(), errorsOnly: z.boolean().optional() },
  async (options) =>
    text(
      need()
        .takeLogs(options)
        .map((l) => `[${l.source} ${l.level}] ${l.text}`)
        .join("\n") || "Nothing new.",
    ),
);

tool(
  server,
  "rio_model",
  "The fake model (rio_launch with fakeModel): queues more replies, and shows what the agent sent it (the last message of each request, which holds tool results).",
  { script: z.array(turnShape).optional() },
  async ({ script }) => {
    const fake = need().fakeModel;
    if (!fake)
      throw new Error("This app has no fake model: launch with fakeModel.");
    if (script) fake.script(script);
    return text(
      fake.requests.map((r, i) => ({
        request: i,
        last: r.last.slice(0, 1500),
      })),
    );
  },
);

tool(
  server,
  "rio_run_scenario",
  "Runs a scenario file (a demo's projects/<name>/scenario.json) in its own fresh app and reports each step; on failure, a screenshot and the accessibility tree. Does not touch the app the other tools drive.",
  { file: z.string() },
  async ({ file }) => {
    const result = await runScenario(file);
    const content: (
      | { type: "text"; text: string }
      | { type: "image"; data: string; mimeType: string }
    )[] = [
      {
        type: "text",
        text: JSON.stringify(
          { ...result, failureSnapshot: undefined, app: undefined },
          null,
          1,
        ),
      },
    ];
    if (!result.ok) {
      const shot = result.screenshots.at(-1);
      if (shot)
        content.push({
          type: "image",
          data: readFileSync(shot).toString("base64"),
          mimeType: "image/png",
        });
      if (result.failureSnapshot)
        content.push({
          type: "text",
          text: `Screen at the failure:\n${result.failureSnapshot.slice(0, 15_000)}`,
        });
    }
    return { content, isError: !result.ok };
  },
);

tool(
  server,
  "rio_close",
  "Closes the app this server launched (or detaches).",
  {},
  async () => {
    await app?.close();
    app = undefined;
    return text("Closed.");
  },
);

const shutdown = async () => {
  await app?.close();
  process.exit(0);
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.stdin.on("close", shutdown);

await server.connect(new StdioServerTransport());
