import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  applyOp,
  evaluate,
  hasErrors,
  type Timeline,
} from "@riocomposer/timeline";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkProject, checkWorkspace } from "./check";
import { formatTimeline } from "./print";
import { createProject, createWorkspace } from "./scaffold";
import {
  createComposition,
  findWorkspaceRoot,
  loadProject,
  loadWorkspace,
  saveTimeline,
} from "./workspace";

let root: string;
const trusted = { runModules: true };

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rio-engine-"));
  await createWorkspace(root, "Test");
});
afterEach(() => rm(root, { recursive: true, force: true }));

const write = async (path: string, content: unknown) => {
  const full = join(root, path);
  await mkdir(join(full, ".."), { recursive: true });
  await writeFile(
    full,
    typeof content === "string" ? content : JSON.stringify(content),
  );
};

const setTimeline = (project: string, timeline: Timeline) =>
  write(`projects/${project}/timelines/main.rio.json`, timeline);

/** B1: a square slides right and back twice with ease, then a star pops in and spins. */
const MOVING_SQUARE: Timeline = {
  format: 1,
  tracks: [
    {
      id: "bg",
      clips: [
        {
          id: "bg",
          module: "rect",
          start: 0,
          duration: 8,
          params: { width: 1920, height: 1080, color: "#111111" },
        },
      ],
    },
    {
      id: "square",
      clips: [
        {
          id: "square",
          module: "rect",
          start: 0,
          duration: 4,
          params: {
            y: 440,
            color: "#3b82f6",
            x: {
              keyframes: [0, 1, 2, 3, 4].map((t) => ({
                t,
                value: t % 2 ? 1320 : 0,
                ease: "inOut" as const,
              })),
            },
          },
        },
      ],
    },
    {
      id: "star",
      clips: [
        {
          id: "star",
          module: "image",
          start: { at: "clip:square.end" },
          duration: 4,
          params: {
            src: "assets/star.svg",
            x: 860,
            y: 440,
            scale: {
              keyframes: [
                { t: 0, value: 0 },
                { t: 0.5, value: 1, ease: "out" },
                { t: 4, value: 1.5 },
              ],
            },
            rotation: {
              keyframes: [
                { t: 0.5, value: 0 },
                { t: 4, value: 360 },
              ],
            },
          },
        },
      ],
    },
  ],
};

describe("a new workspace", () => {
  it("is found from inside a project and checks clean", async () => {
    await createProject(root, "demo");
    expect(
      await findWorkspaceRoot(join(root, "projects", "demo", "timelines")),
    ).toBe(root);
    const check = await checkWorkspace(await loadWorkspace(root, trusted));
    const all = [
      ...check.diagnostics,
      ...check.projects.flatMap((p) => p.diagnostics),
    ];
    expect(all.filter((d) => d.severity !== "info")).toEqual([]);
    expect(check.projects.map((p) => p.name)).toEqual(["demo"]);
  });

  it("refuses a second project with the same name", async () => {
    await createProject(root, "demo");
    await expect(createProject(root, "demo")).rejects.toThrow("already exists");
  });
});

describe("the moving-square benchmark", () => {
  it("is expressed and evaluated", async () => {
    await createProject(root, "b1");
    await setTimeline("b1", MOVING_SQUARE);
    await mkdir(join(root, "projects/b1/assets"), { recursive: true });
    await writeFile(
      join(root, "projects/b1/assets/star.svg"),
      "<svg xmlns='http://www.w3.org/2000/svg'/>",
    );
    const project = await loadProject(await loadWorkspace(root, trusted), "b1");
    expect(checkProject(project).filter((d) => d.severity !== "info")).toEqual(
      [],
    );
    const at = (t: number) =>
      evaluate(project.timeline as Timeline, t, {
        fps: 30,
        resolved: project.resolved,
      });
    expect(at(0.5).layers.find((l) => l.clipId === "square")?.params.x).toBe(
      660,
    );
    expect(at(1).layers.find((l) => l.clipId === "square")?.params.x).toBe(
      1320,
    );
    expect(at(5).layers.map((l) => l.clipId)).toEqual(["bg", "star"]);
    expect(formatTimeline(project)).toContain(
      "star             image        4s → 8s  start = clip:square.end",
    );
  });
});

describe("edit test E1–E4 on the moving square, each one operation", () => {
  const x = (t: Timeline, at: number) =>
    evaluate(t, at, { fps: 30 }).layers.find((l) => l.clipId === "square")
      ?.params.x;
  const keyframes = [0, 1, 2, 3, 4].map((t) => ({
    t,
    value: t % 2 ? 1320 : 0,
    ease: "inOut" as const,
  }));

  it("E1: changes the ease", () => {
    const linear = keyframes.map((k) => ({ ...k, ease: "linear" as const }));
    const { timeline } = applyOp(MOVING_SQUARE, {
      op: "setParam",
      clipId: "square",
      name: "x",
      value: { keyframes: linear },
    });
    expect(x(timeline, 0.2)).toBeCloseTo(264);
    expect(x(MOVING_SQUARE, 0.2)).toBeLessThan(100);
  });

  it("E2: changes how far it moves", () => {
    const shorter = keyframes.map((k) => ({ ...k, value: k.value ? 600 : 0 }));
    const { timeline } = applyOp(MOVING_SQUARE, {
      op: "setParam",
      clipId: "square",
      name: "x",
      value: { keyframes: shorter },
    });
    expect(x(timeline, 1)).toBe(600);
  });

  it("E3: moves the star to a new place at a given moment", () => {
    const { timeline } = applyOp(MOVING_SQUARE, {
      op: "setParam",
      clipId: "star",
      name: "x",
      value: {
        keyframes: [
          { t: 0, value: 860 },
          { t: 2, value: 200, ease: "inOut" },
        ],
      },
    });
    expect(
      evaluate(timeline, 6, { fps: 30 }).layers.find((l) => l.clipId === "star")
        ?.params.x,
    ).toBe(200);
  });

  it("E4: changes a clip's start and length, and its animation and what follows move with it", () => {
    const { timeline } = applyOp(MOVING_SQUARE, {
      op: "updateClip",
      clipId: "square",
      changes: { start: 1, duration: 3 },
    });
    expect(x(timeline, 2)).toBe(1320);
    const star = evaluate(timeline, 4.5, { fps: 30 }).layers.find(
      (l) => l.clipId === "star",
    );
    expect(star?.localTime).toBeCloseTo(0.5);
  });
});

describe("the Brazil marker", () => {
  it("follows its word when the narration changes", async () => {
    await createProject(root, "silicon");
    await write(
      "projects/silicon/script.md",
      "Most silicon comes from a few places, and one of them is Brazil{#brazil}.\n",
    );
    const words = (text: string) =>
      text
        .split(" ")
        .map((w, i) => ({ text: w, start: i * 0.5, end: i * 0.5 + 0.4 }));
    await write(
      "projects/silicon/narration/words.json",
      words("Most silicon comes from a few places and one of them is Brazil"),
    );
    await setTimeline("silicon", {
      format: 1,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "label",
              module: "text",
              start: { at: "marker:brazil", offset: -0.4 },
              duration: 2,
              params: { text: "Brazil" },
            },
          ],
        },
      ],
    });
    const ws = await loadWorkspace(root, trusted);
    let project = await loadProject(ws, "silicon");
    checkProject(project);
    expect(project.resolved?.clips.get("label")?.start).toBeCloseTo(
      12 * 0.5 - 0.4,
    );

    await write(
      "projects/silicon/script.md",
      "Silicon is sand. Most of it comes from a few places, and one of them is Brazil{#brazil}.\n",
    );
    await write(
      "projects/silicon/narration/words.json",
      words(
        "Silicon is sand Most of it comes from a few places and one of them is Brazil",
      ),
    );
    project = await loadProject(ws, "silicon");
    checkProject(project);
    expect(project.resolved?.clips.get("label")?.start).toBeCloseTo(
      16 * 0.5 - 0.4,
    );
  });
});

describe("modules", () => {
  it("loads a workspace module and checks params against it", async () => {
    await write(
      "modules/world-map.ts",
      `import { defineModule, z } from "rio";\nexport default defineModule({ kind: "visual", title: "World map", params: z.object({ focus: z.enum(["world", "brazil"]).default("world") }) });\n`,
    );
    await createProject(root, "p");
    await setTimeline("p", {
      format: 1,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "map",
              module: "world-map",
              start: 0,
              duration: 2,
              params: {
                focus: {
                  keyframes: [
                    { t: 0, value: "world" },
                    { t: 1, value: "chile" },
                  ],
                },
                zoom: 2,
              },
            },
          ],
        },
      ],
    });
    const diagnostics = checkProject(
      await loadProject(await loadWorkspace(root, trusted), "p"),
    );
    expect(
      diagnostics.filter((d) => d.severity === "error").map((d) => d.path),
    ).toEqual([
      "tracks[0].clips[0].params.focus.keyframes[1].value",
      "tracks[0].clips[0].params.zoom",
    ]);
  });

  it("reports a broken module and still loads the others", async () => {
    await write("modules/broken.ts", "export default defineModule({ kind: ");
    await write(
      "modules/ok.ts",
      `import { defineModule, z } from "rio";\nexport default defineModule({ kind: "effect", title: "OK", params: z.object({}) });\n`,
    );
    const ws = await loadWorkspace(root, trusted);
    expect(ws.modules.has("ok")).toBe(true);
    expect(ws.diagnostics).toHaveLength(1);
    expect(ws.diagnostics[0]?.file).toBe("modules/broken.ts");
  });

  it("lets a project module shadow a workspace one", async () => {
    const mod = (title: string) =>
      `import { defineModule, z } from "rio";\nexport default defineModule({ kind: "visual", title: "${title}", params: z.object({}) });\n`;
    await write("modules/card.ts", mod("Shared"));
    await createProject(root, "p");
    await write("projects/p/modules/card.ts", mod("Own"));
    const project = await loadProject(await loadWorkspace(root, trusted), "p");
    expect(project.modules.get("card")?.title).toBe("Own");
  });

  it("does not run workspace code when untrusted", async () => {
    await write("modules/card.ts", "throw new Error('ran')");
    const ws = await loadWorkspace(root, { runModules: false });
    expect(ws.modules.has("card")).toBe(false);
    expect(ws.diagnostics).toEqual([]);
  });
});

describe("HTML modules", () => {
  const card = `<script type="application/json" id="rio-module">{ "title": "Card", "params": { "heading": { "type": "string" } } }</script>
<h1 data-rio-text="heading"></h1><script>window.ran = 1</script>`;

  it("load in an untrusted workspace, saying their scripts wait for trust", async () => {
    await write("modules/card.html", card);
    await write("modules/intro/index.html", "<title>Intro</title><p>hi</p>");
    await write("modules/intro/helper.js", "throw new Error('not a module')");
    const ws = await loadWorkspace(root, { runModules: false });
    expect(ws.modules.get("card")?.title).toBe("Card");
    expect(ws.modules.get("card")?.definition.html?.scripts).toBe(false);
    expect(ws.modules.get("intro")?.title).toBe("Intro");
    expect(ws.modules.has("intro/helper")).toBe(false);
    expect(ws.diagnostics.map((d) => d.severity)).toEqual(["info"]);
  });

  it("check clips against their params and warn about 3D transforms", async () => {
    await write("modules/card.html", card);
    await write(
      "modules/spin.html",
      "<style>.a { transform: rotateY(20deg) }</style>",
    );
    await createProject(root, "p");
    await setTimeline("p", {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "card",
              start: 0,
              duration: 1,
              params: { heading: 3 },
            },
          ],
        },
      ],
    } as unknown as Timeline);
    const ws = await loadWorkspace(root, trusted);
    expect(ws.modules.get("card")?.definition.html?.scripts).toBe(true);
    expect(ws.diagnostics.some((d) => /rotateY/.test(d.message))).toBe(true);
    const diagnostics = checkProject(await loadProject(ws, "p"));
    expect(diagnostics.some((d) => d.path?.includes("heading"))).toBe(true);
  });
});

describe("saving", () => {
  it("refuses to write a timeline made by a newer Rio", async () => {
    await createProject(root, "p");
    await setTimeline("p", { format: 5, tracks: [] } as unknown as Timeline);
    const project = await loadProject(await loadWorkspace(root, trusted), "p");
    expect(hasErrors(project.diagnostics)).toBe(true);
    await expect(
      saveTimeline(project, { format: 1, tracks: [] }),
    ).rejects.toThrow("newer Rio");
    expect(
      JSON.parse(
        await readFile(
          join(root, "projects/p/timelines/main.rio.json"),
          "utf8",
        ),
      ).format,
    ).toBe(5);
  });
});

describe("compositions", () => {
  const chart: Timeline = {
    format: 4,
    markers: [
      { id: "china", at: 0, beat: true },
      { id: "india", at: 2, beat: true },
    ],
    tracks: [
      {
        id: "china",
        clips: [{ id: "china", module: "rect", start: 0, duration: 4 }],
      },
      {
        id: "india",
        clips: [
          {
            id: "india",
            module: "rect",
            start: { at: "marker:india" },
            duration: 2,
          },
        ],
      },
    ],
  };
  const placing = (clip: object): Timeline => ({
    format: 4,
    tracks: [
      {
        id: "t",
        clips: [{ id: "c", module: "chart", start: 0, duration: 10, ...clip }],
      },
    ],
  });

  it("are the other timelines of a project, placed as modules", async () => {
    await createProject(root, "p");
    await write("projects/p/timelines/chart.rio.json", chart);
    await setTimeline("p", placing({ beats: { india: 5 } }));
    const project = await loadProject(await loadWorkspace(root, trusted), "p");
    expect([...project.compositions.keys()]).toEqual(["chart"]);
    expect(project.modules.get("chart")?.source).toBe("composition");
    expect(checkProject(project).filter((d) => d.severity !== "info")).toEqual(
      [],
    );
  });

  it("report beats that are not there, early and outside the clip", async () => {
    await createProject(root, "p");
    await write("projects/p/timelines/chart.rio.json", chart);
    await setTimeline(
      "p",
      placing({ beats: { nope: 1, india: 1, china: 30 } }),
    );
    const project = await loadProject(await loadWorkspace(root, trusted), "p");
    const messages = checkProject(project).map((d) => d.message);
    expect(messages.some((m) => m.includes('no beat "nope"'))).toBe(true);
    expect(messages.some((m) => m.includes("before"))).toBe(true);
    expect(messages.some((m) => m.includes("never happens"))).toBe(true);
  });

  it("report compositions that place each other", async () => {
    await createProject(root, "p");
    const loop = (other: string): Timeline => ({
      format: 4,
      tracks: [
        {
          id: "t",
          clips: [{ id: "x", module: other, start: 0, duration: 1 }],
        },
      ],
    });
    await write("projects/p/timelines/a.rio.json", loop("b"));
    await write("projects/p/timelines/b.rio.json", loop("a"));
    const project = await loadProject(await loadWorkspace(root, trusted), "p");
    const cycles = checkProject(project).filter((d) =>
      d.message.includes("circle"),
    );
    expect(cycles).toHaveLength(1);
  });

  it("are created empty and saved to their own file", async () => {
    await createProject(root, "p");
    const ws = await loadWorkspace(root, trusted);
    let project = await loadProject(ws, "p");
    expect(await createComposition(project, "intro")).toBe("intro");
    await expect(createComposition(project, "main")).rejects.toThrow();
    project = await loadProject(ws, "p");
    expect(checkProject(project).filter((d) => d.severity !== "info")).toEqual(
      [],
    );
    await saveTimeline(project, chart, "intro");
    const saved = JSON.parse(
      await readFile(join(root, "projects/p/timelines/intro.rio.json"), "utf8"),
    );
    expect(saved.markers).toHaveLength(2);
  });
});

describe("effects and transitions", () => {
  it("are checked against their modules and kinds", async () => {
    await createProject(root, "p");
    await setTimeline("p", {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "rect",
              start: 0,
              duration: 2,
              effects: [
                { module: "blur", params: { radius: 4 } },
                { module: "wipe" },
              ],
            },
            {
              id: "b",
              module: "rect",
              start: 2,
              duration: 2,
              transition: {
                module: "crossfade",
                duration: 0.5,
                params: { nope: 1 },
              },
            },
          ],
        },
      ],
    });
    const errors = checkProject(
      await loadProject(await loadWorkspace(root, trusted), "p"),
    ).filter((d) => d.severity === "error");
    expect(errors.map((d) => d.path)).toEqual([
      "tracks[0].clips[0].effects[1].module",
      "tracks[0].clips[1].transition.params.nope",
    ]);
  });
});

describe("assets", () => {
  it("warns about a picture that is not there, and finds one in the workspace", async () => {
    await createProject(root, "p");
    await mkdir(join(root, "assets"), { recursive: true });
    await writeFile(
      join(root, "assets", "here.svg"),
      "<svg xmlns='http://www.w3.org/2000/svg'/>",
    );
    await setTimeline("p", {
      format: 2,
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "a",
              module: "image",
              start: 0,
              duration: 1,
              params: { src: "assets/gone.svg" },
            },
            {
              id: "b",
              module: "image",
              start: 1,
              duration: 1,
              params: { src: "assets/here.svg" },
            },
          ],
        },
      ],
    });
    const found = checkProject(
      await loadProject(await loadWorkspace(root, trusted), "p"),
    ).filter((d) => d.severity === "warning");
    expect(found.map((d) => [d.path, d.message.slice(0, 26)])).toEqual([
      ["tracks[0].clips[0].params", '"assets/gone.svg" does not'],
    ]);
  });
});

describe("cues", () => {
  it("are checked against the module of every clip that follows them", async () => {
    await createProject(root, "p");
    await setTimeline("p", {
      format: 3,
      markers: [
        { id: "a", at: 1, cue: { radius: 4 } },
        { id: "b", at: 2, cue: { radius: "big" } },
        { id: "c", at: 3, cue: { nobody: 1 } },
      ],
      tracks: [
        {
          id: "t",
          clips: [
            {
              id: "box",
              module: "rect",
              start: 0,
              duration: 4,
              params: { radius: { follow: "cues", initial: 0 } },
            },
          ],
        },
      ],
    });
    const found = checkProject(
      await loadProject(await loadWorkspace(root, trusted), "p"),
    ).filter((d) => d.severity !== "info");
    expect(
      found.map((d) => [d.severity, d.path, d.message.slice(0, 40)]),
    ).toEqual([
      [
        "error",
        "tracks[0].clips[0].params.radius",
        'Marker "b" cues radius = "big", which "r',
      ],
      ["warning", "markers[2].cue", 'Marker "c" cues nobody, but no clip foll'],
    ]);
  });
});
