import {
  AGENT_BACKENDS,
  type AgentBackendId,
} from "../../common/agentBackends";
import type { Settings } from "../../common/settings";
import { type Scope, settingsJsonSchema } from "../../common/settings";

/**
 * The JSON Schema of `~/.riocomposer/settings.json`. Built from what is installed
 * right now, so themes, commands, widgets and models
 * autocomplete and validate in the editor.
 */

type Named = { id: string; title?: string; description?: string };

export type SettingsSchemaInput = {
  themes: { id: string; name: string }[];
  commands: Named[];
  views: Named[];
  /** The models of the backend that runs the chats; `backend` says whose they are (pi when unset). */
  models: { provider: string; id: string; name: string; backend?: string }[];
};

type Schema = Record<string, unknown>;

/** A string limited to known ids (with descriptions for the suggestions), or any string if none are known. */
const oneOfIds = (items: Named[], description: string): Schema =>
  items.length === 0
    ? { type: "string", description }
    : {
        type: "string",
        description,
        enum: items.map((item) => item.id),
        markdownEnumDescriptions: items.map(
          (item) =>
            [item.title, item.description].filter(Boolean).join(" — ") ||
            item.id,
        ),
      };

/** Like `oneOfIds`, but other strings are allowed too (warn, don't fail) — e.g. a view from an extension that is still loading. */
const knownIds = (items: Named[], description: string): Schema =>
  items.length === 0
    ? { type: "string", description }
    : {
        description,
        anyOf: [oneOfIds(items, description), { type: "string" }],
      };

const ICON = {
  type: "string",
  description:
    'A lucide icon name, e.g. "server", "git-branch", "chart-line" (https://lucide.dev/icons).',
};

export const buildSettingsSchema = (
  input: SettingsSchemaInput,
  scope: Scope = "user",
): Schema => {
  const schema = settingsJsonSchema(scope);
  if (scope !== "user") return schema;
  const viewId = knownIds(input.views, "A widget id.");

  const piModels = input.models.filter((m) => (m.backend ?? "pi") === "pi");
  /** A backend's model, as the id its own CLI takes. */
  const backendModel = (backend: AgentBackendId, description: string) => {
    const models = input.models.filter((m) => m.backend === backend);
    return models.length === 0
      ? { type: "string", description }
      : {
          description,
          anyOf: [
            {
              type: "string",
              enum: models.map((m) => m.id),
              markdownEnumDescriptions: models.map((m) => m.name),
            },
            { type: "string" },
          ],
        };
  };
  const executable = (binary: string): Schema => ({
    type: "string",
    description: `The \`${binary}\` binary to run, when it is not on your PATH.`,
  });

  const modelsByProvider = new Map<string, typeof input.models>();
  for (const model of piModels) {
    modelsByProvider.set(model.provider, [
      ...(modelsByProvider.get(model.provider) ?? []),
      model,
    ]);
  }
  const model: Schema = {
    description: "The provider and model used by pi.",
    ...(modelsByProvider.size > 0 && {
      anyOf: [...modelsByProvider].map(([provider, models]) => ({
        properties: {
          provider: { const: provider },
          id: {
            enum: models.map((m) => m.id),
            markdownEnumDescriptions: models.map((m) => m.name),
          },
        },
      })),
    }),
  };

  type Node<T> = {
    properties: { [K in keyof T]-?: Node<NonNullable<T[K]>> };
    items: T extends Array<infer Item> ? Node<Item> : never;
    additionalProperties: T extends Record<string, infer Value>
      ? Node<Value>
      : never;
  };
  const props = (schema as unknown as Node<Settings>).properties;
  Object.assign(
    props.theme,
    oneOfIds(
      input.themes.map((t) => ({ id: t.id, title: t.name })),
      "Color theme.",
    ),
  );
  const binding = props.keybindings.items.properties;
  Object.assign(
    binding.command,
    oneOfIds(input.commands, "The command to run."),
  );
  Object.assign(binding.key, {
    description: 'For example "meta+k" or a chord like "ctrl+k ctrl+c".',
  });
  Object.assign(binding.args, {
    description: "Arguments passed to the command.",
  });
  Object.assign(binding.when, {
    description: 'Only when this holds, e.g. "focusedWidget == rio.viewport".',
  });
  const views = props.views.properties;
  Object.assign(views.order, {
    items: viewId,
    uniqueItems: true,
    description: "Widget ids in left bar order. Other widgets follow.",
  });
  Object.assign(views.hidden, {
    items: viewId,
    uniqueItems: true,
    description: "Widgets to open manually.",
  });
  Object.assign(views.overrides, { propertyNames: viewId });
  Object.assign(views.overrides.additionalProperties.properties.icon, ICON);
  Object.assign(views.overrides.additionalProperties.properties.agentPrompt, {
    description: "Instructions for the agent while this widget is on screen.",
  });
  const agent = props.agent.properties;
  Object.assign(agent.backend, {
    markdownEnumDescriptions: AGENT_BACKENDS.map(
      (b) => `${b.name}: ${b.description}`,
    ),
  });
  Object.assign(agent.model, model);
  Object.assign(agent.cwd, {
    description: "Working directory for the agent. Applies on restart.",
  });
  Object.assign(agent.endpoint.properties.token, {
    description: "Environment variable holding the token, as $NAME.",
  });
  Object.assign(agent.claudeCode.properties.apiKey, {
    description: "Anthropic API key environment variable, as $NAME.",
  });
  for (const [key, backend, binary] of [
    ["claudeCode", "claude-code", "claude"],
    ["codex", "codex", "codex"],
  ] as const) {
    const options = agent[key].properties;
    Object.assign(options.model, backendModel(backend, "Model id."));
    Object.assign(options.executable, executable(binary));
  }
  return schema;
};
