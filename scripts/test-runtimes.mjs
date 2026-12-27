/**
 * Install the package as users get it, and check that it draws the same in
 * Chrome, in Cloudflare's Workers runtime and in Node.js. Needs all of `dist`,
 * the WebAssembly engine, and Chrome (`CHROME_PATH` if it is somewhere else).
 *
 *   npm install --no-save miniflare@4
 *   npm run build && npm run test:runtimes
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Miniflare } from "miniflare";
import puppeteer from "puppeteer-core";
import { rolldown } from "rolldown";
import { build, preview } from "vite";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const app = mkdtempSync(join(tmpdir(), "sone-runtimes-"));
const font = readFileSync(join(root, "test/fixtures/fonts/NotoSansKhmer.ttf"));

const npm = (cwd, ...args) =>
  execFileSync("npm", args, {
    cwd,
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "inherit"],
  });

const [{ filename }] = JSON.parse(
  npm(root, "pack", "--ignore-scripts", "--json", "--pack-destination", app),
);
writeFileSync(join(app, "package.json"), '{ "type": "module" }\n');
npm(app, "install", "--no-audit", "--no-fund", `./${filename}`);
copyFileSync(join(root, "test/runtimes/draw.js"), join(app, "draw.js"));

async function inNode() {
  process.env.SONE_ENGINE = "wasm";
  const { draw } = await import(pathToFileURL(join(app, "draw.js")).href);
  return draw(font);
}

async function inChrome() {
  writeFileSync(
    join(app, "index.html"),
    `<!doctype html><script type="module">
      import { draw } from "./draw.js";
      window.draw = (font) => draw(Uint8Array.from(atob(font), (c) => c.charCodeAt(0)));
    </script>`,
  );
  await build({ root: app, logLevel: "warn" });
  const server = await preview({ root: app, logLevel: "warn" });
  const browser = await puppeteer.launch({
    executablePath:
      process.env.CHROME_PATH ??
      (process.platform === "darwin"
        ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
        : "/usr/bin/google-chrome"),
    headless: true,
    args: ["--no-sandbox"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error("Chrome:", error));
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.draw != null);
    return await page.evaluate(
      (font) => window.draw(font),
      font.toString("base64"),
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

/** With `nodejs_compat`, a Worker looks like Node.js but cannot load addons. */
async function inWorkers(compatibilityFlags) {
  writeFileSync(
    join(app, "worker.js"),
    `import { configureSkia } from "sone";
    import wasmFile from "sone/sone.wasm";
    import { draw } from "./draw.js";
    configureSkia({ wasmFile });
    export default {
      async fetch(request) {
        return Response.json(await draw(await request.arrayBuffer()));
      },
    };`,
  );
  const bundle = await rolldown({
    input: join(app, "worker.js"),
    external: [/^node:/],
    plugins: [
      {
        name: "wasm-module",
        resolveId: (id) =>
          id === "sone/sone.wasm"
            ? { id: "./sone.wasm", external: true }
            : null,
      },
    ],
  });
  const { output } = await bundle.generate({ format: "esm" });
  const miniflare = new Miniflare({
    compatibilityDate: "2026-08-01",
    compatibilityFlags,
    modules: [
      ...output.map(({ fileName, code }) => ({
        type: "ESModule",
        path: fileName,
        contents: code,
      })),
      {
        type: "CompiledWasm",
        path: "sone.wasm",
        contents: readFileSync(
          join(app, "node_modules/sone/prebuilt/sone.wasm"),
        ),
      },
    ],
  });
  try {
    const response = await miniflare.dispatchFetch("http://localhost", {
      method: "POST",
      body: font,
    });
    const text = await response.text();
    assert.equal(response.status, 200, text);
    return JSON.parse(text);
  } finally {
    await miniflare.dispose();
  }
}

try {
  const expected = await inNode();
  const { pixels: _, ...starts } = expected;
  assert.deepEqual(starts, { png: "\x89PNG\r", pdf: "%PDF-", svg: "<?xml" });
  for (const [name, run] of [
    ["Chrome", inChrome],
    ["Workers", () => inWorkers([])],
    ["Workers with nodejs_compat", () => inWorkers(["nodejs_compat"])],
  ]) {
    assert.deepEqual(await run(), expected, name);
    console.log(`${name}: the same as Node.js`);
  }
} finally {
  rmSync(app, { recursive: true });
}
