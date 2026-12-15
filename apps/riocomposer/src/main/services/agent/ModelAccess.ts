import type { Settings } from "../../../common/host-contract";

export const ENDPOINT_TOKEN_ENV = "RIOCOMPOSER_ENDPOINT_TOKEN";

export type ModelCredentials = { baseUrl: string; token: string };

export type ModelAccessDeps = {
  getSettings: () => Settings;
  env: NodeJS.ProcessEnv;
};

/**
 * The optional Anthropic-compatible endpoint in `agent.endpoint`. Its token is
 * a `$NAME` reference resolved from the environment at use time, so no secret
 * is ever stored in settings.json.
 */
export class ModelAccess {
  constructor(private readonly deps: ModelAccessDeps) {}

  async credentials(): Promise<ModelCredentials | undefined> {
    const { baseUrl, token } = this.deps.getSettings().agent.endpoint ?? {};
    const resolved = token?.startsWith("$")
      ? this.deps.env[token.slice(1)]
      : undefined;
    return baseUrl && resolved ? { baseUrl, token: resolved } : undefined;
  }
}
