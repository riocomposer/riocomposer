import { defineUiExtension } from "@riocomposer/sdk";
import { MessageSquare, Plus, Square } from "lucide-react";
import { z } from "zod";
import { ChatWidget } from "./ChatWidget";

export default defineUiExtension({
  activate(ctx) {
    ctx.widgets.register({
      id: "riocomposer.chat",
      title: "Chat",
      description:
        "One active conversation with the agent and a history of previous sessions",
      icon: MessageSquare,
      component: ChatWidget,
    });
    ctx.commands.register({
      id: "agent.newSession",
      title: "New Chat Session",
      category: "Agent",
      icon: Plus,
      execute: () => ctx.commands.execute("agent.newChat"),
    });
    ctx.commands.register({
      id: "agent.abort",
      title: "Stop",
      category: "Agent",
      icon: Square,
      execute: () => ctx.agent.chat(ctx.agentChats.activeId()).abort(),
    });
    ctx.commands.register({
      id: "agent.ask",
      title: "Ask…",
      category: "Agent",
      description:
        "Sends a message to the agent in the chat showing, as if the user had typed it.",
      args: z.object({ prompt: z.string().optional() }),
      execute: async (args) => {
        const prompt =
          args.prompt ?? (await ctx.dialogs.input("Ask the agent"));
        if (!prompt) return;
        await ctx.commands.execute("agent.focusChat");
        await ctx.agent.chat(ctx.agentChats.activeId()).prompt(prompt);
      },
    });
  },
});
