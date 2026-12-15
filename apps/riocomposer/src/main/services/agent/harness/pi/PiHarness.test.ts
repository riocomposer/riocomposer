import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ModelRuntime } from "@earendil-works/pi-coding-agent";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ENDPOINT_TOKEN_ENV, type ModelAccess } from "../../ModelAccess";
import { PiHarness } from "./PiHarness";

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
      .mockResolvedValue({} as ModelRuntime);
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
    vi.spyOn(ModelRuntime, "create").mockResolvedValue({} as ModelRuntime);
    const { harness, agentDir } = createHarness(undefined);

    await Reflect.get(harness, "createModelRuntime").call(harness);

    expect(existsSync(join(agentDir, "models.json"))).toBe(false);
    expect(process.env[ENDPOINT_TOKEN_ENV]).toBeUndefined();
  });
});
