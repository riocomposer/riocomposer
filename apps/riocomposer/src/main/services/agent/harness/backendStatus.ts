import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { AgentBackendStatus } from "@riocomposer/sdk";
import { AGENT_BACKENDS } from "../../../../common/agentBackends";
import type { Settings } from "../../../../common/host-contract";

export type RunResult = { code: number; stdout: string };
export type Run = (file: string, args: string[]) => Promise<RunResult>;

export const run: Run = (file, args) =>
  new Promise((resolve) => {
    execFile(
      file,
      args,
      { timeout: 10_000, env: process.env },
      (error, stdout, stderr) => {
        const code = error
          ? typeof error.code === "number"
            ? error.code
            : 127
          : 0;
        resolve({ code, stdout: String(stdout || stderr).trim() });
      },
    );
  });

const TRIPLES: Record<string, string> = {
  "darwin-arm64": "aarch64-apple-darwin",
  "darwin-x64": "x86_64-apple-darwin",
  "linux-arm64": "aarch64-unknown-linux-musl",
  "linux-x64": "x86_64-unknown-linux-musl",
  "win32-arm64": "aarch64-pc-windows-msvc",
  "win32-x64": "x86_64-pc-windows-msvc",
};

const resolveFile = (specifier: string): string | undefined => {
  try {
    const path = createRequire(join(process.cwd(), "noop.js")).resolve(
      specifier,
    );
    return existsSync(path) ? path : undefined;
  } catch {
    return undefined;
  }
};

/** The `codex` the Codex SDK ships for this platform, which does not need the user's own install. */
export const bundledCodex = (): string | undefined => {
  const key = `${process.platform}-${process.arch}`;
  const triple = TRIPLES[key];
  if (!triple) return undefined;
  const exe = process.platform === "win32" ? "codex.exe" : "codex";
  const manifest = resolveFile(`@openai/codex-${key}/package.json`);
  if (!manifest) return undefined;
  const file = join(manifest, "..", "vendor", triple, "bin", exe);
  return existsSync(file) ? file : undefined;
};

/** The `claude` the Agent SDK ships for this platform. */
export const bundledClaude = (): string | undefined =>
  resolveFile(
    `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}/claude`,
  );

const capitalize = (text: string) =>
  text.charAt(0).toUpperCase() + text.slice(1);

const info = (id: string) => {
  const backend = AGENT_BACKENDS.find((b) => b.id === id);
  if (!backend) throw new Error(`Unknown backend ${id}`);
  return { id, name: backend.name, description: backend.description };
};

const CLAUDE_INSTALL = "curl -fsSL https://claude.ai/install.sh | bash";
const CODEX_INSTALL = "curl -fsSL https://chatgpt.com/codex/install.sh | sh";

const claudeStatus = async (
  settings: Settings,
  env: NodeJS.ProcessEnv,
  runCommand: Run,
): Promise<AgentBackendStatus> => {
  const base = info("claude-code");
  const options = settings.agent?.claudeCode;
  const key = options?.apiKey?.replace(/^\$/, "");
  if (key && env[key]) {
    return {
      ...base,
      state: "ready",
      summary: "Logged in · Anthropic API key",
      steps: [],
    };
  }
  const file = options?.executable ?? bundledClaude() ?? "claude";
  const result = await runCommand(file, ["auth", "status"]);
  if (result.code === 127) {
    return {
      ...base,
      state: "unavailable",
      summary: "Not installed",
      steps: [
        { text: "Open Terminal." },
        { text: "Paste this and press Return:", command: CLAUDE_INSTALL },
        { text: "Come back here and press Check now." },
      ],
    };
  }
  try {
    const auth = JSON.parse(result.stdout) as {
      loggedIn?: boolean;
      authMethod?: string;
      subscriptionType?: string;
    };
    if (auth.loggedIn) {
      return {
        ...base,
        state: "ready",
        summary: auth.subscriptionType
          ? `Logged in · Claude ${capitalize(auth.subscriptionType)} plan`
          : "Logged in",
        steps: [],
      };
    }
  } catch {}
  return {
    ...base,
    state: "needs-setup",
    summary: "Not logged in",
    steps: [
      { text: "Open Terminal." },
      { text: "Run this, then sign in:", command: "claude" },
      { text: "Come back here and press Check now." },
    ],
  };
};

const codexStatus = async (
  settings: Settings,
  runCommand: Run,
): Promise<AgentBackendStatus> => {
  const base = info("codex");
  const file = settings.agent?.codex?.executable ?? bundledCodex() ?? "codex";
  const version = await runCommand(file, ["--version"]);
  if (version.code !== 0) {
    return {
      ...base,
      state: "unavailable",
      summary:
        version.code === 127 ? "Installed, but won't start" : "Won't start",
      steps: [
        {
          text: "Install Codex outside npm (the npm package can lose its binary):",
        },
        { text: "Open Terminal and paste this:", command: CODEX_INSTALL },
        { text: "Or, with Homebrew:", command: "brew install --cask codex" },
        { text: "Come back here and press Check now." },
      ],
    };
  }
  const login = await runCommand(file, ["login", "status"]);
  const how = /using (.+?)\.?$/i.exec(login.stdout)?.[1];
  if (login.code === 0) {
    return {
      ...base,
      state: "ready",
      summary: how ? `Logged in · ${how}` : "Logged in",
      steps: [],
    };
  }
  return {
    ...base,
    state: "needs-setup",
    summary: "Not logged in",
    steps: [
      { text: "Open Terminal." },
      { text: "Run this, then sign in:", command: "codex login" },
      { text: "Come back here and press Check now." },
    ],
  };
};

/** Each agent, checked now: is it installed, is it logged in, and what to do if not. */
export const checkBackends = async (
  settings: Settings,
  env: NodeJS.ProcessEnv = process.env,
  runCommand: Run = run,
): Promise<AgentBackendStatus[]> => [
  {
    ...info("pi"),
    state: "ready",
    summary: "Ready · any model, any provider",
    steps: [],
  },
  await claudeStatus(settings, env, runCommand),
  await codexStatus(settings, runCommand),
];
