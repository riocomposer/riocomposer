import {
  AGENT_BACKENDS,
  type AgentBackendId,
} from "../../common/agentBackends";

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

export const buildSettingsSchema = (input: SettingsSchemaInput): Schema => {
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
    type: "object",
    description: 'pi\'s model (agent.backend "pi").',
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
                'Only when this holds, e.g. "focusedWidget == riocomposer.chat" or "focusedWidget == rio.viewport".',
            },
          },
        },
      },
      views: {
        type: "object",
        description:
          "Views are widgets, by id: order the left bar, keep a widget from being placed on its own, rename or re-icon it, and give it its own instructions for the agent.",
        additionalProperties: false,
        properties: {
          order: {
            type: "array",
            description:
              "Widget ids in the order the left bar shows them; others follow.",
            uniqueItems: true,
            items: viewId,
          },
          hidden: {
            type: "array",
            description:
              "Widgets never placed in their part on their own; they can still be opened by hand.",
            uniqueItems: true,
            items: viewId,
          },
          overrides: {
            type: "object",
            description: "Changes to how a widget is presented, by id.",
            propertyNames: viewId,
            additionalProperties: {
              type: "object",
              additionalProperties: false,
              properties: {
                title: { type: "string" },
                icon: ICON,
                description: { type: "string" },
                agentPrompt: {
                  type: "string",
                  description:
                    "Instructions added to the agent's system prompt while this widget is on screen. Shown as a prompt tag in the chat.",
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
          backend: {
            type: "string",
            description:
              "Which agent runs the chats. The chat looks and works the same whichever it is; changing it reopens the chats.",
            enum: AGENT_BACKENDS.map((b) => b.id),
            markdownEnumDescriptions: AGENT_BACKENDS.map(
              (b) => `${b.name}: ${b.description}`,
            ),
          },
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
          claudeCode: {
            type: "object",
            description: 'Claude Code (agent.backend "claude-code").',
            additionalProperties: false,
            properties: {
              model: backendModel(
                "claude-code",
                "A model alias or id, e.g. opus, sonnet or claude-opus-5-5.",
              ),
              apiKey: {
                type: "string",
                pattern: "^\\$[A-Za-z_][A-Za-z0-9_]*$",
                description:
                  "An Anthropic API key, as the environment variable holding it ($NAME). Without it, your Claude Code login is used.",
              },
              executable: executable("claude"),
            },
          },
          codex: {
            type: "object",
            description: 'Codex (agent.backend "codex").',
            additionalProperties: false,
            properties: {
              model: backendModel("codex", "A Codex model id."),
              executable: executable("codex"),
            },
          },
          opencode: {
            type: "object",
            description: 'OpenCode (agent.backend "opencode").',
            additionalProperties: false,
            properties: {
              model: backendModel(
                "opencode",
                "provider/model, e.g. openrouter/anthropic/claude-sonnet-4.",
              ),
              executable: executable("opencode"),
            },
          },
        },
      },
      mcp: {
        type: "object",
        description:
          "Lets agents outside Rio, such as Claude Code, run its commands over MCP. Connect one with `rio mcp` as its MCP server. Their changes still wait for your OK.",
        additionalProperties: false,
        properties: {
          enabled: {
            type: "boolean",
            description:
              "Serve MCP on 127.0.0.1. The address and a token are written to mcp.json in Riocomposer's home folder, readable only by you.",
          },
          port: {
            type: "integer",
            minimum: 0,
            maximum: 65535,
            description: "The port; 0 (the default) picks a free one.",
          },
        },
      },
    },
  };
};
