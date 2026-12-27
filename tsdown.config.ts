import { defineConfig } from "tsdown";

const entries = ["index", "shiki", "dataset", "qrcode"];
const platforms = ["node", "browser", "workerd", "edge-light"];

export default defineConfig({
  entry: Object.fromEntries(
    [...entries, ...platforms.map((name) => `platform/${name}`)].map((name) => [
      name,
      `src/${name}.ts`,
    ]),
  ),
  sourcemap: false,
  clean: true,
  minify: false,
  dts: true,
  format: "esm",
  target: false,
  // The engine, which package.json's "imports" finds next to the built files.
  external: [/^#/, /\.wasm(\?module)?$/],
  plugins: [
    {
      // The source runs on Node.js as it is. Once built, "imports" picks the
      // file for the runtime.
      name: "platform",
      resolveId: (id, importer) =>
        importer != null && id.endsWith("/platform/node.ts")
          ? { id: "#platform", external: true }
          : null,
    },
  ],
});
