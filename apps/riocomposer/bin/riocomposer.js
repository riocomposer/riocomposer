#!/usr/bin/env node
import { spawn } from "node:child_process";
import path from "node:path";
import electronBinary from "electron";

const appDir = path.join(import.meta.dirname, "..");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronBinary, [appDir, ...process.argv.slice(2)], {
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
    console.error(`riocomposer exited with signal ${signal}`);
    process.exit(1);
  }
  process.exit(code);
});
