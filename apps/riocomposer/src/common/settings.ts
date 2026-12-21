import { z } from "zod";
import { AGENT_BACKENDS } from "./agentBackends";

const text = z.string().optional();
const secret = z
  .string()
  .regex(/^\$[A-Za-z_][A-Za-z0-9_]*$/)
  .optional();
const cli = { model: text, executable: text };
export const columnWidth = z.int().min(96).max(480);
const shared = {
  timelineNamesWidth: columnWidth
    .default(160)
    .describe(
      "Initial timeline names column width in pixels. Double-click the divider to restore it.",
    ),
};
export const settingsSchema = z.strictObject({
  theme: z.string().default("dark").describe("Color theme."),
  keybindings: z
    .array(
      z.strictObject({
        key: z.string(),
        command: z.string(),
        args: z.unknown().optional(),
        when: text,
      }),
    )
    .default([])
    .describe("Extra keybindings registered after the defaults."),
  views: z
    .strictObject({
      order: z.array(z.string()).optional(),
      hidden: z.array(z.string()).optional(),
      overrides: z
        .record(
          z.string(),
          z.strictObject({
            title: text,
            icon: text,
            description: text,
            agentPrompt: text,
          }),
        )
        .optional(),
    })
    .default({})
    .describe("Widget order, visibility and presentation."),
  agent: z
    .strictObject({
      backend: z.enum(AGENT_BACKENDS.map((b) => b.id)).optional(),
      cwd: text,
      model: z
        .strictObject({ provider: z.string(), id: z.string() })
        .optional(),
      thinkingLevel: text,
      endpoint: z.strictObject({ baseUrl: text, token: secret }).optional(),
      claudeCode: z.strictObject({ ...cli, apiKey: secret }).optional(),
      codex: z.strictObject(cli).optional(),
    })
    .default({})
    .describe("Chat backend and model preferences."),
  mcp: z
    .strictObject({
      enabled: z.boolean().optional(),
      port: z.int().min(0).max(65535).optional(),
    })
    .optional()
    .describe("Expose Rio commands over local MCP."),
  ...shared,
});
export type Settings = z.infer<typeof settingsSchema>;
export const defaults = settingsSchema.parse({});
export type WorkspaceSettings = Pick<Settings, keyof typeof shared>;
export type Scope = "user" | "workspace" | "local";
export function settingsJsonSchema(scope: Scope) {
  const schema = z.toJSONSchema(
    scope === "user" ? settingsSchema : z.strictObject(shared),
    {
      target: "draft-7",
      io: "input",
    },
  );
  return { ...schema, additionalProperties: false };
}
export function readSettings(value: unknown, scope: Scope, strict = false) {
  const entries: Partial<Settings> = {};
  if (!value || typeof value !== "object" || Array.isArray(value))
    return entries;
  for (const [key, input] of Object.entries(value)) {
    if (input === undefined && !strict) continue;
    const definition =
      Object.hasOwn(settingsSchema.shape, key) &&
      (scope === "user" || Object.hasOwn(shared, key))
        ? settingsSchema.shape[key as keyof Settings]
        : undefined;
    const parsed = definition?.safeParse(input);
    if (!parsed?.success) {
      const message = `Invalid or disallowed ${scope} setting: ${key}`;
      if (strict) throw new Error(message);
      console.warn(message);
    } else
      Object.assign(entries, {
        [key]: input === undefined ? undefined : parsed.data,
      });
  }
  return entries;
}
