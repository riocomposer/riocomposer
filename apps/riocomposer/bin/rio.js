#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";

const HEADLESS = new Set([
  "new",
  "check",
  "timeline",
  "mcp",
  "help",
  "--help",
  "-h",
]);
// These draw frames, so they run in Electron, without the workbench.
const RENDER = new Set(["render", "snapshot"]);
const args = process.argv.slice(2);
const appDir = path.join(import.meta.dirname, "..");

if (args[0] && HEADLESS.has(args[0])) {
  const { runCli } = await import(path.join(appDir, "out/main/cli.js"));
  const command = args[0].startsWith("-") ? "help" : args[0];
  process.exit(await runCli([command, ...args.slice(1)]));
}

const { default: electronBinary } = await import("electron");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const appArgs =
  args[0] && RENDER.has(args[0])
    ? [
        `--rio-cli=${Buffer.from(JSON.stringify({ args, cwd: process.cwd() })).toString("base64url")}`,
      ]
    : args.map((arg) =>
        arg.startsWith("-") ? arg : `--workspace=${path.resolve(arg)}`,
      );

const child = spawn(electronBinary, [appDir, ...appArgs], {
  stdio: "inherit",
  env,
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    if (!child.killed) child.kill(signal);
  });
}

child.on("close", (code, signal) => {
  if (code === null) {
    console.error(`rio exited with signal ${signal}`);
    process.exit(1);
  }
  process.exit(code);
});
