import { describe, expect, it } from "vitest";
import { defaultSettings } from "../../main/services/store/SettingsService";
import {
  buildSettingsSchema,
  type SettingsSchemaInput,
} from "./settingsSchema";

const input: SettingsSchemaInput = {
  themes: [
    { id: "dark", name: "Dark" },
    { id: "light", name: "Light" },
  ],
  commands: [{ id: "views.next", title: "View: Next View" }],
  views: [{ id: "riocomposer.home", title: "Home" }],
  models: [
    { provider: "anthropic", id: "claude-opus-5-5", name: "Claude Opus 5.5" },
    { provider: "anthropic", id: "claude-haiku-5-5", name: "Claude Haiku 5.5" },
    { provider: "openai", id: "gpt-x", name: "GPT X" },
  ],
};

type Json = Record<string, any>;
const schema = buildSettingsSchema(input) as Json;

describe("buildSettingsSchema", () => {
  it("rejects unknown top-level keys", () => {
    expect(schema.additionalProperties).toBe(false);
    expect(Object.keys(schema.properties)).toEqual([
      "theme",
      "keybindings",
      "views",
      "agent",
      "mcp",
    ]);
  });

  it("limits themes and keybinding commands to installed ones", () => {
    expect(schema.properties.theme.enum).toEqual(["dark", "light"]);
    expect(schema.properties.keybindings.items.properties.command.enum).toEqual(
      ["views.next"],
    );
  });

  it("suggests known view ids but accepts others", () => {
    const viewId = schema.properties.views.properties.hidden.items;
    expect(viewId.anyOf[0].enum).toEqual(["riocomposer.home"]);
    expect(viewId.anyOf[1]).toEqual({ type: "string" });
  });

  it("pairs each provider with its own model ids", () => {
    const model = schema.properties.agent.properties.model;
    expect(model.anyOf).toEqual([
      {
        properties: {
          provider: { const: "anthropic" },
          id: {
            enum: ["claude-opus-5-5", "claude-haiku-5-5"],
            markdownEnumDescriptions: ["Claude Opus 5.5", "Claude Haiku 5.5"],
          },
        },
      },
      {
        properties: {
          provider: { const: "openai" },
          id: { enum: ["gpt-x"], markdownEnumDescriptions: ["GPT X"] },
        },
      },
    ]);
  });

  it("falls back to plain strings when nothing is known yet", () => {
    const empty = buildSettingsSchema({
      themes: [],
      commands: [],
      views: [],
      models: [],
    }) as Json;
    expect(empty.properties.theme).toMatchObject({ type: "string" });
    expect(empty.properties.theme.enum).toBeUndefined();
    expect(empty.properties.agent.properties.model.anyOf).toBeUndefined();
  });
});

type Node = Record<string, any>;

/** Every key of `value` must be a property of `node`, all the way down. */
const missingFrom = (node: Node, value: unknown, path: string): string[] => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const properties: Node = node.properties ?? {};
  return Object.entries(value).flatMap(([key, child]) =>
    properties[key] === undefined
      ? [`${path}.${key}`]
      : missingFrom(properties[key], child, `${path}.${key}`),
  );
};

describe("the settings schema and the settings the app writes", () => {
  it("allows every setting the app writes by default, so the editor shows no false errors", () => {
    expect(missingFrom(schema, defaultSettings, "settings")).toEqual([]);
  });

  it("allows an agent endpoint whose token is an environment variable", () => {
    const endpoint = schema.properties.agent.properties.endpoint;
    expect(Object.keys(endpoint.properties).sort()).toEqual([
      "baseUrl",
      "token",
    ]);
    const pattern = new RegExp(endpoint.properties.token.pattern);
    expect(pattern.test("$ANTHROPIC_AUTH_TOKEN")).toBe(true);
    expect(pattern.test("sk-ant-secret")).toBe(false);
    expect(
      missingFrom(
        schema,
        { agent: { endpoint: { baseUrl: "https://x", token: "$T" } } },
        "settings",
      ),
    ).toEqual([]);
  });

  it("allows every agent backend and their options, and only their models where they belong", () => {
    const agent = schema.properties.agent.properties;
    expect(agent.backend.enum).toEqual([
      "pi",
      "claude-code",
      "codex",
      "opencode",
    ]);
    expect(
      missingFrom(
        schema,
        {
          agent: {
            backend: "claude-code",
            claudeCode: {
              model: "opus",
              apiKey: "$ANTHROPIC_API_KEY",
              executable: "/x/claude",
            },
            codex: { model: "gpt-5", executable: "/x/codex" },
            opencode: { model: "openrouter/anthropic/claude-sonnet-4" },
          },
        },
        "settings",
      ),
    ).toEqual([]);
    expect(
      new RegExp(agent.claudeCode.properties.apiKey.pattern).test("sk-ant-x"),
    ).toBe(false);

    const withClaude = buildSettingsSchema({
      ...input,
      models: [
        {
          provider: "anthropic",
          id: "opus",
          name: "Opus",
          backend: "claude-code",
        },
      ],
    }) as Json;
    const props = withClaude.properties.agent.properties;
    expect(props.model.anyOf).toBeUndefined();
    expect(props.claudeCode.properties.model.anyOf[0].enum).toEqual(["opus"]);
  });
});
