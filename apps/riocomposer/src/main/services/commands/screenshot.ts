import { content, defineCommand, image, text } from "@riocomposer/core";
import type { WebContents } from "electron";
import { z } from "zod";
import type { HostServer } from "../../rpc/HostServer";

/**
 * `workbench.screenshot`: what the person sees, as a picture an agent can look
 * at. It waits for the screen to settle first, leaving out the agent's own
 * turn, which is what is asking.
 */
export const screenshotCommand = (
  server: HostServer,
  getWebContents: () => WebContents | undefined,
) =>
  defineCommand({
    id: "workbench.screenshot",
    title: "Screenshot",
    category: "Workbench",
    hidden: true,
    description:
      "A picture of the window, one part of it (left, center, bottom, right) or the tab showing one widget, as the user sees it. Parts and widget ids come from workbench.getState.",
    args: z.object({
      part: z.enum(["left", "center", "bottom", "right"]).optional(),
      widget: z
        .string()
        .optional()
        .describe("A widget id, e.g. rio.viewport; it must be on screen."),
    }),
    execute: async ({ part, widget }) => {
      const contents = getWebContents();
      if (!contents) throw new Error("No window is open.");
      const settled = await server
        .requestRenderer("screen.whenIdle", {
          timeoutMs: 5000,
          ignore: ["agent"],
        })
        .catch(() => undefined);
      const area = widget ? { widget } : part ? { part } : undefined;
      const bounds = area
        ? await server.requestRenderer("screen.bounds", area)
        : undefined;
      const name = widget
        ? `widget ${widget}`
        : part
          ? `the ${part} part`
          : "the window";
      if (area && !bounds) throw new Error(`${name} is not on screen.`);
      let picture = await contents.capturePage(
        bounds
          ? {
              x: Math.round(bounds.x),
              y: Math.round(bounds.y),
              width: Math.round(bounds.width),
              height: Math.round(bounds.height),
            }
          : undefined,
      );
      if (picture.getSize().width > 1400)
        picture = picture.resize({ width: 1400 });
      return content(
        text(
          `Screenshot of ${name}.${settled && !settled.idle ? ` The screen was still busy (${settled.busy.join(", ")}).` : ""}`,
        ),
        image(picture.toPNG().toString("base64")),
      );
    },
  });
