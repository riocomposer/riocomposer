import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENDPOINT_TOKEN_ENV, type ModelAccess } from "../../ModelAccess";
import { loginMethods, PiHarness } from "./PiHarness";

const agentDirs: string[] = [];

const createHarness = (
  credentials: { baseUrl: string; token: string } | undefined,
) => {
  const agentDir = mkdtempSync(join(tmpdir(), "riocomposer-pi-harness-"));
  agentDirs.push(agentDir);
  const harness = new PiHarness({
    agentDir,
    cwd: agentDir,
    appendSystemPrompt: "",
    modelAccess: {
      credentials: async () => credentials,
    } as unknown as ModelAccess,
    dialogs: {
      confirm: vi.fn(),
      input: vi.fn(),
      select: vi.fn(),
      notify: vi.fn(),
      openExternal: vi.fn(),
    },
    emit: vi.fn(),
  });
  return { harness, agentDir };
};

afterEach(() => {
  delete process.env[ENDPOINT_TOKEN_ENV];
  vi.restoreAllMocks();
  for (const agentDir of agentDirs.splice(0)) {
    rmSync(agentDir, { recursive: true, force: true });
  }
});

describe("PiHarness model endpoint", () => {
  it("overrides the anthropic provider and keeps the token out of models.json", async () => {
    const create = vi
      .spyOn(ModelRuntime, "create")
      .mockResolvedValue({ refresh: async () => ({}) } as never);
    const { harness, agentDir } = createHarness({
      baseUrl: "https://litellm.test",
      token: "sk-secret",
    });

    await Reflect.get(harness, "createModelRuntime").call(harness);

    const modelsPath = join(agentDir, "models.json");
    const written = readFileSync(modelsPath, "utf8");
    expect(JSON.parse(written)).toEqual({
      providers: {
        anthropic: {
          baseUrl: "https://litellm.test",
          apiKey: `$${ENDPOINT_TOKEN_ENV}`,
          authHeader: true,
        },
      },
    });
    expect(written).not.toContain("sk-secret");
    expect(process.env[ENDPOINT_TOKEN_ENV]).toBe("sk-secret");
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ modelsPath }),
    );
  });

  it("removes models.json when no endpoint is configured", async () => {
    vi.spyOn(ModelRuntime, "create").mockResolvedValue({
      refresh: async () => ({}),
    } as never);
    const { harness, agentDir } = createHarness(undefined);

    await Reflect.get(harness, "createModelRuntime").call(harness);

    expect(existsSync(join(agentDir, "models.json"))).toBe(false);
    expect(process.env[ENDPOINT_TOKEN_ENV]).toBeUndefined();
  });
});

describe("loginMethods", () => {
  const provider = (id: string, auth: object) =>
    ({ id, name: id, auth, getModels: () => [] }) as never;

  it("offers a provider's sign-in and its key", () => {
    expect(
      loginMethods(
        provider("openrouter", {
          oauth: { name: "OpenRouter", loginLabel: "Sign in with OpenRouter" },
          apiKey: { name: "OpenRouter API key", login: async () => ({}) },
        }),
      ),
    ).toEqual([
      { type: "oauth", label: "Sign in with OpenRouter" },
      { type: "api_key", label: "OpenRouter API key" },
    ]);
  });

  it("leaves Claude subscriptions to the Claude Code backend", () => {
    expect(
      loginMethods(
        provider("anthropic", {
          oauth: { name: "Anthropic (Claude Pro/Max)", isSubscription: true },
          apiKey: { name: "Anthropic API key", login: async () => ({}) },
        }),
      ),
    ).toEqual([{ type: "api_key", label: "Anthropic API key" }]);
  });

  it("skips keys that can only come from the environment", () => {
    expect(
      loginMethods(provider("bedrock", { apiKey: { name: "AWS" } })),
    ).toEqual([]);
  });
});
