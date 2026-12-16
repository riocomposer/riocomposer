import type { UiExtension } from "@riocomposer/sdk";
import chat from "./chat/ui";
import type { BuiltinExtensionId } from "./manifest";
import prompts from "./prompts/ui";
import rio from "./rio/ui";
import settings from "./settings/ui";

/** Built-in ui halves, compiled into the renderer. They use only the public SDK. */
export const builtinUiExtensions: Partial<
  Record<BuiltinExtensionId, UiExtension>
> = {
  rio,
  chat,
  prompts,
  settings,
};
