import { defineConfig } from "tsup";

export default defineConfig([
  {
    entry: ["src/index.ts"],
    format: ["esm"],
    dts: true,
    clean: false,
    outDir: "dist",
    external: ["react"],
  },
  {
    entry: ["src/host.ts"],
    format: ["esm", "cjs"],
    dts: true,
    outDir: "dist",
  },
]);
