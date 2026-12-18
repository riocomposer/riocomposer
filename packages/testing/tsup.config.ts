import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/mcp.ts"],
  format: ["esm"],
  dts: { entry: "src/index.ts" },
  sourcemap: true,
  clean: true,
  outDir: "dist",
  external: ["playwright-core", "@modelcontextprotocol/sdk", "zod"],
});
