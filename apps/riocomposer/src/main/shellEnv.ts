import { execFileSync } from "node:child_process";

const START = "__RIOCOMPOSER_ENV_START__";

/**
 * Apps started from the Dock or Finder get launchd's bare environment, so the
 * agent could not find git, node or Homebrew tools, nor the variables that
 * configuration references point at ($JIRA_API_TOKEN, …). Takes the user's
 * login-shell environment instead: PATH is replaced, other variables only fill
 * gaps. Skipped when the `riocomposer` CLI already passed its own environment.
 */
export const adoptLoginShellEnv = (): void => {
  if (
    process.platform !== "darwin" ||
    process.env.RIOCOMPOSER_LAUNCHED_FROM_CLI
  )
    return;
  try {
    const output = execFileSync(
      process.env.SHELL ?? "/bin/zsh",
      ["-ilc", `printf '${START}'; env -0`],
      {
        encoding: "utf8",
        timeout: 5000,
        maxBuffer: 4 * 1024 * 1024,
        stdio: ["ignore", "pipe", "ignore"],
      },
    );
    const body = output.split(START).at(-1) ?? "";
    for (const entry of body.split("\0")) {
      const separator = entry.indexOf("=");
      if (separator <= 0) continue;
      const name = entry.slice(0, separator);
      const value = entry.slice(separator + 1);
      if (name === "PATH") {
        if (value) process.env.PATH = value;
      } else if (process.env[name] === undefined) {
        process.env[name] = value;
      }
    }
  } catch {
    // Keep launchd's environment if the shell is slow or broken.
  }
};
