import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostContext } from "@riocomposer/sdk/host";
import { LocalFileSystem } from "../../main/services/fs/LocalFileSystem";
export const testContext = (
  args: string[],
  emit: () => void = () => {},
): HostContext => {
  const storage = new Map<string, unknown>();
  return {
    extension: { id: "rio", displayName: "Rio", path: "" },
    paths: {
      home: tmpdir(),
      riocomposerHome: mkdtempSync(join(tmpdir(), "rio-test-home-")),
    },
    notify() {},
    commands: {
      register: () => ({ dispose() {} }),
      execute: async () => {
        throw new Error("No commands in tests.");
      },
    },
    rpc: { handle: () => ({ dispose() {} }), emit },
    secrets: {} as HostContext["secrets"],
    storage: {
      get: async (k) => storage.get(k) as never,
      set: async (k, v) => void storage.set(k, v),
    },
    fs: new LocalFileSystem(),
    log: { info() {}, warn() {}, error() {} },
    launch: { args },
    render: async () => {
      throw new Error("No rendering in tests.");
    },
  };
};
