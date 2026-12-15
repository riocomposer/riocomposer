import { defineUiExtension } from "@riocomposer/sdk";
import { MessageSquare, Plus, Square } from "lucide-react";
import { ChatWidget } from "./ChatWidget";

export default defineUiExtension({
  activate(ctx) {
    ctx.widgets.register({
      id: "riocomposer.chat",
      title: "Agent",
      description: "One conversation with the agent, a tab of the agent panel",
      icon: MessageSquare,
      component: ChatWidget,
    });
    ctx.commands.register({
      id: "agent.newSession",
      title: "New Session in This Chat",
      category: "Agent",
      icon: Plus,
      execute: () => ctx.agent.chat(ctx.agentChats.activeId()).newSession(),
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
      args: {
        type: "object",
        properties: { prompt: { type: "string" } },
      },
      execute: async (args?: { prompt?: string }) => {
        const prompt =
          args?.prompt ?? (await ctx.dialogs.input("Ask the agent"));
        if (!prompt) return;
        await ctx.commands.execute("agent.focusChat");
        await ctx.agent.chat(ctx.agentChats.activeId()).prompt(prompt);
      },
    });
  },
});
