import { describe, expect, it } from "vitest";
import type { Settings } from "../../../../common/host-contract";
import { checkBackends, type Run } from "./backendStatus";

const settings = (agent: Settings["agent"] = {}) =>
  ({ theme: "", keybindings: [], views: {}, agent }) as unknown as Settings;

const results =
  (table: Record<string, { code: number; stdout?: string }>): Run =>
  async (file, args) => {
    const hit = table[`${file.split("/").pop()} ${args.join(" ")}`];
    return { code: hit?.code ?? 127, stdout: hit?.stdout ?? "" };
  };

const byId = async (run: Run) =>
  Object.fromEntries(
    (await checkBackends(settings(), {}, run)).map((b) => [b.id, b]),
  );

describe("checkBackends", () => {
  it("is ready when both are installed and logged in", async () => {
    const all = await byId(
      results({
        "claude auth status": {
          code: 0,
          stdout: JSON.stringify({ loggedIn: true, subscriptionType: "Pro" }),
        },
        "codex --version": { code: 0 },
        "codex login status": { code: 0, stdout: "Logged in using ChatGPT" },
      }),
    );
    expect(all.pi?.state).toBe("ready");
    expect(all["claude-code"]).toMatchObject({
      state: "ready",
      summary: "Logged in · Claude Pro plan",
    });
    expect(all.codex).toMatchObject({
      state: "ready",
      summary: "Logged in · ChatGPT",
    });
  });

  it("says how to log in, and how to install", async () => {
    const all = await byId(
      results({
        "claude auth status": {
          code: 0,
          stdout: JSON.stringify({ loggedIn: false }),
        },
      }),
    );
    expect(all["claude-code"]?.state).toBe("needs-setup");
    expect(all["claude-code"]?.steps.map((s) => s.command)).toContain("claude");
    expect(all.codex?.state).toBe("unavailable");
    expect(
      all.codex?.steps.some((s) => s.command?.includes("install.sh")),
    ).toBe(true);
  });

  it("counts an Anthropic key in the environment as ready", async () => {
    const all = await checkBackends(
      settings({ claudeCode: { apiKey: "$MY_KEY" } }),
      { MY_KEY: "x" },
      results({}),
    );
    expect(all.find((b) => b.id === "claude-code")?.state).toBe("ready");
  });
});
