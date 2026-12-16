import type { HostExtension } from "@riocomposer/sdk/host";
import type { BuiltinExtensionId } from "./manifest";
import rio from "./rio/host";

/** Built-in host halves, run in the main process. They use only the public SDK (and Node). */
export const builtinHostExtensions: Partial<
  Record<BuiltinExtensionId, HostExtension>
> = {
  rio,
};
