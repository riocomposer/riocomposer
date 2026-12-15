import { defineUiExtension } from "@riocomposer/sdk";
import { ScrollText } from "lucide-react";
import { PromptsWidget } from "./PromptsWidget";

export default defineUiExtension({
  activate(ctx) {
    ctx.widgets.register({
      id: "riocomposer.prompts",
      title: "Prompts",
      description: "Every prompt that shapes the agents, read-only",
      icon: ScrollText,
      component: PromptsWidget,
    });
    ctx.commands.register({
      id: "prompts.list",
      title: "List Prompts",
      category: "Prompts",
      hidden: true,
      description: "Every prompt that exists: id, title, where it is used.",
      execute: async () =>
        (await ctx.prompts.list()).map((p) => ({
          id: p.id,
          title: p.title,
          area: p.area,
          runtime: p.runtime,
          placement: p.placement,
          source: p.source,
        })),
    });
    ctx.commands.register({
      id: "prompts.get",
      title: "Get a Prompt",
      category: "Prompts",
      hidden: true,
      description:
        "A prompt's wording, with {{variables}} where data is filled in.",
      args: {
        type: "object",
        properties: { id: { type: "string" } },
        required: ["id"],
      },
      execute: async ({ id }: { id: string }) => {
        const prompt = (await ctx.prompts.list()).find((p) => p.id === id);
        if (!prompt) throw new Error(`There is no prompt "${id}".`);
        return prompt;
      },
    });
    ctx.views.register({
      id: "riocomposer.prompts",
      title: "Prompts",
      description: "Every prompt the agents and models are given",
      icon: ScrollText,
      order: 17,
      layout: { widget: "riocomposer.prompts" },
    });
  },
});
