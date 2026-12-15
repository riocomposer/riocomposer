/**
 * The JSON Schema of `~/.riocomposer/settings.json`. Built from what is installed
 * right now, so themes, commands, views and models
 * autocomplete and validate in the editor.
 */

type Named = { id: string; title?: string; description?: string };

export type SettingsSchemaInput = {
  themes: { id: string; name: string }[];
  commands: Named[];
  views: Named[];
  models: { provider: string; id: string; name: string }[];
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

const POSITIONS = {
  type: "string",
  enum: ["top", "bottom"],
  description:
    'Where the view sits in the left bar. "bottom" pins it next to Settings.',
};

const ICON = {
  type: "string",
  description:
    'A lucide icon name, e.g. "server", "git-branch", "chart-line" (https://lucide.dev/icons).',
};

export const buildSettingsSchema = (input: SettingsSchemaInput): Schema => {
  const viewId = knownIds(input.views, "A view id.");

  const modelsByProvider = new Map<string, typeof input.models>();
  for (const model of input.models) {
    modelsByProvider.set(model.provider, [
      ...(modelsByProvider.get(model.provider) ?? []),
      model,
    ]);
  }
  const model: Schema = {
    type: "object",
    description: "The agent's model.",
    required: ["provider", "id"],
    additionalProperties: false,
    properties: {
      provider: { type: "string" },
      id: { type: "string" },
    },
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

  return {
    $schema: "http://json-schema.org/draft-07/schema#",
    type: "object",
    additionalProperties: false,
    properties: {
      theme: {
        ...oneOfIds(
          input.themes.map((t) => ({ id: t.id, title: t.name })),
          "Color theme.",
        ),
        default: "dark",
      },
      keybindings: {
        type: "array",
        description:
          "Extra keybindings. They are registered after the defaults, so they win.",
        items: {
          type: "object",
          required: ["key", "command"],
          additionalProperties: false,
          properties: {
            key: {
              type: "string",
              description:
                'e.g. "meta+k", "ctrl+shift+p", or a chord: "ctrl+k ctrl+c".',
            },
            command: oneOfIds(input.commands, "The command to run."),
            args: { description: "Arguments passed to the command." },
            when: {
              type: "string",
              description:
                'Only when this holds, e.g. "focusedWidget == riocomposer.chat" or "activeView == riocomposer.home".',
            },
          },
        },
      },
      views: {
        type: "object",
        description:
          "The left bar: rename, hide or reorder views, and give a view its own instructions for the agent.",
        additionalProperties: false,
        properties: {
          order: {
            type: "array",
            description:
              "View ids in the order they appear; unlisted views follow in their default order.",
            uniqueItems: true,
            items: viewId,
          },
          hidden: {
            type: "array",
            description: "Views hidden from the left bar.",
            uniqueItems: true,
            items: viewId,
          },
          overrides: {
            type: "object",
            description:
              "Changes to how a view is presented, by id. Its widgets are arranged in the view itself.",
            propertyNames: viewId,
            additionalProperties: {
              type: "object",
              additionalProperties: false,
              properties: {
                title: { type: "string" },
                icon: ICON,
                description: { type: "string" },
                position: POSITIONS,
                agentPrompt: {
                  type: "string",
                  description:
                    "Instructions added to the agent's system prompt while this view is showing. Shown as a prompt tag in the agent panel.",
                },
              },
            },
          },
        },
      },
      agent: {
        type: "object",
        additionalProperties: false,
        properties: {
          cwd: {
            type: "string",
            description:
              "The agent's working directory. Defaults to your home folder. Applies on restart.",
          },
          model,
          thinkingLevel: { type: "string" },
          endpoint: {
            type: "object",
            description:
              "An Anthropic-compatible endpoint (such as a LiteLLM proxy) added to pi's own providers. Applies to new sessions.",
            additionalProperties: false,
            properties: {
              baseUrl: {
                type: "string",
                description: "https://litellm.example.com",
              },
              token: {
                type: "string",
                pattern: "^\\$[A-Za-z_][A-Za-z0-9_]*$",
                description:
                  "The environment variable holding the token, as $NAME. Never the token itself.",
              },
            },
          },
        },
      },
    },
  };
};
