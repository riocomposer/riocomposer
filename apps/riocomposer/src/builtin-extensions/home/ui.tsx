import { defineUiExtension } from "@riocomposer/sdk";
import { House } from "lucide-react";

/** The first view: it starts empty, and the user fills it with whatever widgets they want. */
export default defineUiExtension({
  activate(ctx) {
    ctx.views.register({
      id: "riocomposer.home",
      title: "Home",
      description: "Your own arrangement of widgets",
      icon: House,
      order: 0,
      layout: { split: "row", children: [] },
    });
  },
});
