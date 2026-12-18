import type { UiEndpoint } from "@riocomposer/core";
import type { HostServer } from "../../rpc/HostServer";

/** The workbench as the router reaches it, through the renderer's requests (ADR 0030). */
export const createUiEndpoint = (server: HostServer): UiEndpoint => ({
  list: () => server.requestRenderer("commands.listLocal"),
  run: (id, args, caller) =>
    server.requestRenderer("commands.runLocal", id, args, caller),
  describe: (id, args) => server.requestRenderer("commands.describe", id, args),
  approve: (request) => server.requestRenderer("approvals.request", request),
});
