import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  splitting: true,
  sourcemap: true,
  clean: false,
  outDir: "dist",
  external: ["react", "react-dom", "react/jsx-runtime"],
});
