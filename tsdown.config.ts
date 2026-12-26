import { defineConfig } from "tsdown";

export default defineConfig({
  entry: ["index", "shiki", "dataset", "qrcode"].map((name) => `src/${name}.ts`),
  sourcemap: false,
  clean: true,
  minify: false,
  dts: true,
  format: ["esm", "cjs"],
  target: false,
  // The engine, which package.json's "imports" finds next to the built files.
  external: [/^#/],
});
