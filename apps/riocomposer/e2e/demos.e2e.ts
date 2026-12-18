import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { examplesDir, runScenario } from "@riocomposer/testing";
import { describe, expect, it } from "vitest";

/** Every demo project that carries a scenario.json is replayed as a person would use it (ADR 0029). */
const projects = join(examplesDir(), "projects");
const scenarios = existsSync(projects)
  ? readdirSync(projects)
      .map((name) => join(projects, name, "scenario.json"))
      .filter((file) => existsSync(file))
  : [];

describe.skipIf(scenarios.length === 0)("the demos' scenarios", () => {
  it.each(scenarios)("%s", async (file) => {
    const result = await runScenario(file);
    const failed = result.steps.find((s) => !s.ok);
    expect(
      failed
        ? `${JSON.stringify(failed.step)}: ${failed.error} (see ${result.outDir})`
        : "ok",
    ).toBe("ok");
  });
});
