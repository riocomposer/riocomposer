import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "../../../..");

/** Anything that would tie the UI to one agent backend (ADR 0031). */
const BACKEND_IMPORT =
  /from\s+["'](?:[^"']*\/services\/agent\/[^"']*|@earendil-works\/[^"']*|@anthropic-ai\/claude-agent-sdk[^"']*|@openai\/codex-sdk[^"']*|@opencode-ai\/[^"']*)["']/;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });

describe("the agent's UI", () => {
  it("never imports an agent backend", () => {
    const offenders = ["renderer", "builtin-extensions", "common"]
      .flatMap((dir) => files(join(SRC, dir)))
      .filter((file) => BACKEND_IMPORT.test(readFileSync(file, "utf8")))
      .map((file) => relative(SRC, file));
    expect(offenders).toEqual([]);
  });
});
