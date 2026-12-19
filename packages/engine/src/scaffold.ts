import { mkdir, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import {
  CURRENT_FORMAT,
  jsonSchemas,
  type ProjectFile,
  type Timeline,
} from "@riocomposer/timeline";
import { PROJECT_FILE, WORKSPACE_FILE } from "./workspace";

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const schemaRef = (fromDir: string, root: string, kind: string) =>
  relative(fromDir, join(root, ".rio", "schemas", `${kind}.schema.json`))
    .split("\\")
    .join("/");

const AGENTS_MD = `# Making videos in this Rio workspace

This folder is a Rio workspace: projects share the modules, assets and skills here.

- \`projects/<name>/project.rio.json\` — size, fps, and which timeline and script the project uses.
- \`projects/<name>/timelines/main.rio.json\` — tracks of clips. Each clip has a \`module\`, a \`start\`, a \`duration\` (seconds) and \`params\`. The first track is drawn at the back.
- \`projects/<name>/timelines/<id>.rio.json\` — compositions: timelines built once and placed as one clip with \`"module": "<id>"\` (a chart, a title card, a scene). A marker with \`"beat": true\` in one is a beat: placed, the composition plays up to the beat, holds, and goes on when the placing clip's \`"beats"\` says: \`"beats": { "india": { "at": "marker:india" } }\` (seconds from the clip's start, or an anchor, usually a script word). Anchor what happens after a beat to its marker. Beats with no time are played through.
- \`projects/<name>/script.md\` — the narration. Put a marker right after a word: \`one of them is Brazil{#brazil}.\` Anchor anything to it with \`{ "at": "marker:brazil", "offset": -0.4 }\`, and it stays on that word when the script is rewritten.
- A time is seconds, or an anchor: \`marker:<id>\`, \`clip:<id>.start\`, \`clip:<id>.end\`, with an optional \`offset\`.
- A param is a value, \`{ "keyframes": [{ "t": 0, "value": 0 }, { "t": 1, "value": 100, "ease": "inOut" }] }\` (t is seconds from the clip's start, or an anchor) or \`{ "bind": "clip.progress", "map": { "to": [0, 100] } }\`.
- \`modules/*.ts\` — reusable modules: \`import { defineModule, z } from "rio"; export default defineModule({ kind: "visual", title, params: z.object({...}) })\`. A project's own \`modules/\` can shadow one with the same name. Built in: rect, text, image.
- Effects and transitions are shader modules (\`shader: "void main() { o = texture(u0, uv); }"\`; number params arrive as \`u<Name>\`). On a clip: \`"effects": [{ "module": "blur", "params": { "radius": 8 } }]\` and \`"transition": { "module": "wipe", "duration": 0.8 }\` (how it arrives over the clip before it on its track). An effect module used as a clip filters every track below it. Built in: blur, vignette, grade; crossfade, wipe, slide.
- A marker can carry a cue, \`Brazil{#brazil focus=BR}\`, and a param written \`{ "follow": "cues" }\` takes each cue's value on its word.
- \`modules/*.html\` (or \`modules/<name>/index.html\`) — an HTML page as a clip, drawn full-frame by Chromium; best for text, layout and charts. Declare it in \`<script type="application/json" id="rio-module">{ "title": "...", "params": { "heading": { "type": "string", "default": "Hi" }, "lift": { "type": "number", "default": 0 } } }</script>\`. Each frame Rio sets every param as a CSS variable on \`:root\` (\`calc(var(--lift) * 1px)\`), plus \`--rio-time\` and \`--rio-progress\`; fills \`[data-rio-text="heading"]\` with the param; and moves CSS animations and the GSAP timelines in \`window.__timelines\` to the clip's time. Use 2D transforms only, and no network URLs: copy libraries and pictures into the workspace. Scripts run only in a trusted workspace.

Check your work with the \`rio\` command:

- \`rio check\` — every problem, with the file and the path inside it. Fix them all.
- \`rio timeline <project>\` — the timeline as text with resolved times; \`--at <seconds>\` shows what is on screen then.
`;

const SCRIPT_MD = `# Script

Write the narration here. Put a marker right after a word to time things to it, like this{#example}.
`;

export const writeSchemas = async (root: string): Promise<void> => {
  const dir = join(root, ".rio", "schemas");
  await mkdir(dir, { recursive: true });
  for (const [kind, schema] of Object.entries(jsonSchemas())) {
    await writeFile(join(dir, `${kind}.schema.json`), json(schema));
  }
};

const mustNotExist = async (path: string, what: string) => {
  if (await stat(path).catch(() => undefined))
    throw new Error(`${what} already exists: ${path}`);
};

export const createWorkspace = async (
  root: string,
  name: string,
): Promise<void> => {
  await mustNotExist(join(root, WORKSPACE_FILE), "A workspace");
  for (const dir of ["modules", "assets", "skills", "projects"])
    await mkdir(join(root, dir), { recursive: true });
  await writeFile(
    join(root, WORKSPACE_FILE),
    json({
      $schema: schemaRef(root, root, "workspace"),
      format: CURRENT_FORMAT.workspace,
      name,
    }),
  );
  await writeFile(join(root, "AGENTS.md"), AGENTS_MD);
  // Videos and frames are made from the project, so they stay out of git.
  await writeFile(join(root, ".gitignore"), "renders/\n", { flag: "wx" }).catch(
    () => undefined,
  );
  await writeSchemas(root);
};

export type NewProjectOptions = {
  width?: number;
  height?: number;
  fps?: number;
};

export const createProject = async (
  root: string,
  name: string,
  options: NewProjectOptions = {},
): Promise<string> => {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name)) {
    throw new Error(
      `"${name}" cannot be a project name: use letters, digits, - and _.`,
    );
  }
  const dir = join(root, "projects", name);
  await mustNotExist(dir, "A project");
  await mkdir(join(dir, "timelines"), { recursive: true });
  await mkdir(join(dir, "assets"), { recursive: true });
  const width = options.width ?? 1920;
  const height = options.height ?? 1080;
  const project: ProjectFile = {
    $schema: schemaRef(dir, root, "project"),
    format: CURRENT_FORMAT.project,
    name,
    width,
    height,
    fps: options.fps ?? 30,
    timeline: "timelines/main.rio.json",
    script: "script.md",
    words: "narration/words.json",
  };
  const timeline: Timeline = {
    $schema: schemaRef(join(dir, "timelines"), root, "timeline"),
    format: CURRENT_FORMAT.timeline,
    tracks: [
      {
        id: "background",
        clips: [
          {
            id: "bg",
            module: "rect",
            start: 0,
            duration: 5,
            params: { width, height, color: "#0b0b0f" },
          },
        ],
      },
      {
        id: "titles",
        clips: [
          {
            id: "title",
            module: "text",
            start: 0.5,
            duration: 4,
            params: {
              text: name,
              x: 160,
              y: height / 2 - 60,
              size: 120,
              opacity: {
                keyframes: [
                  { t: 0, value: 0 },
                  { t: 0.6, value: 1, ease: "out" },
                ],
              },
            },
          },
        ],
      },
    ],
  };
  await writeFile(join(dir, PROJECT_FILE), json(project));
  await writeFile(join(dir, "timelines", "main.rio.json"), json(timeline));
  await writeFile(join(dir, "script.md"), SCRIPT_MD);
  return dir;
};
