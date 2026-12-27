/**
 * Make small apps with the tools people use, without any configuration for Sone,
 * and check that each draws the same as Node.js. Installs the tools in a temporary
 * folder. Needs all of `dist`, both engines, and Chrome (`CHROME_PATH` if it is
 * somewhere else).
 *
 *   npm run build && npm run test:bundlers [-- part of a name]
 */
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import puppeteer from "puppeteer-core";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const work = mkdtempSync(join(tmpdir(), "sone-bundlers-"));
const windows = process.platform === "win32";
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1", CI: "1" };
delete env.SONE_ENGINE;

const run = (cwd, command, ...args) =>
  new Promise((resolve, reject) =>
    execFile(
      command,
      args,
      { cwd, env, shell: windows, maxBuffer: 1e8 },
      (error, stdout, stderr) =>
        error
          ? reject(
              new Error(`${command} ${args.join(" ")}\n${stdout}${stderr}`),
            )
          : resolve(stdout),
    ),
  );

/** Start a server that says its URL, and stop it after `use`. */
async function serving(cwd, [command, ...args], use) {
  const child = spawn(command, args, {
    cwd,
    env,
    shell: windows,
    detached: true,
  });
  let output = "";
  try {
    const url = await new Promise((resolve, reject) => {
      const read = (data) => {
        output += stripVTControlCharacters(String(data));
        const found = output.match(/http:\/\/(localhost|127\.0\.0\.1):\d+/);
        if (found) resolve(found[0]);
      };
      child.stdout.on("data", read);
      child.stderr.on("data", read);
      child.on("exit", () => reject(new Error(output)));
      setTimeout(
        () => reject(new Error(`No server:\n${output}`)),
        60_000,
      ).unref();
    });
    return await use(url);
  } catch (error) {
    error.message += `\n${output}`;
    throw error;
  } finally {
    try {
      process.kill(-child.pid);
    } catch {}
  }
}

/** Serve a folder of built files. */
async function serveFiles(folder, use) {
  const types = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".wasm": "application/wasm",
  };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://localhost");
    const file = join(folder, pathname === "/" ? "index.html" : pathname);
    if (!existsSync(file)) return response.writeHead(404).end();
    response.setHeader("content-type", types[extname(file)] ?? "font/ttf");
    response.end(readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, resolve));
  try {
    return await use(`http://localhost:${server.address().port}`);
  } finally {
    server.close();
  }
}

/** What each app does. Pages put the result in their title. */
const page = `import { draw } from "./draw.js";
fetch("/font.ttf").then((font) => font.arrayBuffer()).then(draw).then(
  (result) => { document.title = JSON.stringify(result); },
  (error) => { document.title = "Error: " + error.message; },
);
`;
const html = (script) =>
  `<!doctype html><meta charset="utf-8"><title>wait</title>${script}`;
const worker = page
  .replaceAll("document.title = ", "postMessage(")
  .replaceAll("; }", "); }");

function makeApp(folder, files) {
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, name)), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
}
const font = readFileSync(join(root, "test/fixtures/fonts/NotoSansKhmer.ttf"));
const drawing = readFileSync(join(root, "test/runtimes/draw.js"));

const vite = (version) => ({
  tools: [`vite@${version}`],
  files: {
    "index.html": html('<script type="module" src="/page.js"></script>'),
    "worker.html": html(`<script type="module">
      new Worker(new URL("./worker.js", import.meta.url), { type: "module" })
        .onmessage = ({ data }) => { document.title = data; };
    </script>`),
    "page.js": page,
    "worker.js": worker,
    "draw.js": drawing,
    "public/font.ttf": font,
  },
  async check(app) {
    await serving(app, ["npx", "vite", "--port", "0"], async (url) => {
      await inChrome(`${url}/`, "development");
      await inChrome(`${url}/worker.html`, "worker in development");
    });
    await run(app, "npx", "vite", "build");
    await serveFiles(join(app, "dist"), (url) => inChrome(url, "build"));
  },
});

const next = (bundler) => ({
  tools: ["next@16", "react@19", "react-dom@19"],
  type: undefined,
  files: {
    "app/layout.jsx": `export default ({ children }) =>
      <html><head><title>wait</title></head><body>{children}</body></html>;`,
    "app/page.jsx": `"use client";
      import { useEffect } from "react";
      export default function Page() {
        useEffect(() => { import("../page.js"); }, []);
        return null;
      }`,
    "app/node/route.js": `import { readFile } from "node:fs/promises";
      import { draw } from "../../draw.js";
      export const dynamic = "force-dynamic";
      export async function GET() {
        const result = await draw(await readFile("public/font.ttf"));
        const { sharedObjects } = process.report.getReport();
        const native = sharedObjects.some((file) => /sone[^/\\\\]*\\.node$/.test(file));
        return Response.json({ ...result, native });
      }`,
    "app/edge/route.js": `import { draw } from "../../draw.js";
      export const runtime = "edge";
      export async function POST(request) {
        return Response.json(await draw(await request.arrayBuffer()));
      }`,
    "page.js": page,
    "draw.js": drawing,
    "public/font.ttf": font,
  },
  async check(app) {
    const requests = async (url, mode) => {
      const { native, ...drawn } = await json(await fetch(`${url}/node`));
      assert.equal(native, true, `${mode}: the native engine is used`);
      same(drawn, `route in ${mode}`, "native");
      const edge = await fetch(`${url}/edge`, { method: "POST", body: font });
      same(await json(edge), `edge route in ${mode}`);
      await inChrome(url, `page in ${mode}`);
    };
    const start = ["npx", "next"];
    await run(app, ...start, "build", `--${bundler}`);
    // With webpack, a deployment needs `serverExternalPackages`.
    if (bundler === "turbopack") {
      const traced = readFileSync(
        join(app, ".next/server/app/node/route.js.nft.json"),
        "utf8",
      );
      assert.match(traced, /sone[^"/]*\.node"/, "the addon is deployed");
    }
    await serving(app, [...start, "start", "-p", "0"], (url) =>
      requests(url, "a build"),
    );
    await serving(app, [...start, "dev", `--${bundler}`, "-p", "0"], (url) =>
      requests(url, "development"),
    );
  },
});

const APPS = {
  "Vite 5": vite(5),
  "Vite 7": vite(7),
  "Vite 8": vite(8),
  webpack: {
    tools: ["webpack@5", "webpack-cli@6"],
    files: { "page.js": page, "draw.js": drawing },
    async check(app) {
      await run(
        app,
        "npx",
        "webpack",
        "--mode",
        "production",
        "--entry",
        "./page.js",
      );
      makeApp(join(app, "dist"), {
        "index.html": html('<script defer src="/main.js"></script>'),
        "font.ttf": font,
      });
      await serveFiles(join(app, "dist"), (url) => inChrome(url, "build"));
    },
  },
  "Next.js": next("turbopack"),
  "Next.js with webpack": next("webpack"),
  Wrangler: {
    tools: ["wrangler@4"],
    files: {
      "worker.js": `import { draw } from "./draw.js";
        export default {
          async fetch(request) {
            return Response.json(await draw(await request.arrayBuffer()));
          },
        };`,
      "draw.js": drawing,
    },
    async check(app) {
      for (const flags of [[], ["--compatibility-flags", "nodejs_compat"]]) {
        await serving(
          app,
          ["npx", "wrangler", "dev", "worker.js", "--port", "0"].concat(
            ["--compatibility-date", "2026-08-01"],
            flags,
          ),
          async (url) => {
            const response = await fetch(url, { method: "POST", body: font });
            same(await json(response), `a Worker ${flags.at(-1) ?? ""}`);
          },
        );
      }
    },
  },
  // How Vercel, Nitro and others find the files of a function.
  "File tracing": {
    tools: ["@vercel/nft@1"],
    files: { "app.js": 'import "./draw.js";', "draw.js": drawing },
    async check(app) {
      const trace = `import { nodeFileTrace } from "@vercel/nft";
        const { fileList } = await nodeFileTrace(["app.js"]);
        console.log([...fileList].join("\\n"));`;
      writeFileSync(join(app, "trace.js"), trace);
      const files = await run(app, "node", "trace.js");
      assert.match(files, /sone-[^/\\]+[/\\]sone\.node$/m);
      assert.match(files, /sone\.wasm$/m);
    },
  },
};

const browser = await puppeteer.launch({
  executablePath:
    process.env.CHROME_PATH ??
    (process.platform === "darwin"
      ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
      : "/usr/bin/google-chrome"),
  args: ["--no-sandbox"],
});

/** What Node.js draws. The engines round some pixels differently. */
const expected = {};
const same = (result, name, engine = "wasm") =>
  assert.deepEqual(result, expected[engine], name);

async function json(response) {
  const text = await response.text();
  assert.equal(response.status, 200, text);
  return JSON.parse(text);
}

async function inChrome(url, name) {
  const tab = await browser.newPage();
  try {
    await tab.goto(url);
    await tab.waitForFunction(() => /^[{E]/.test(document.title));
    const title = await tab.title();
    assert.match(title, /^\{/, `${name}: ${title}`);
    same(JSON.parse(title), name);
  } finally {
    await tab.close();
  }
}

/** Pack a folder as npm would publish it. */
async function pack(folder) {
  const [{ filename }] = JSON.parse(
    await run(
      folder,
      "npm",
      "pack",
      "--ignore-scripts",
      "--json",
      "--pack-destination",
      work,
    ),
  );
  return join(work, filename);
}

try {
  const { platform, arch } = process;
  const libc = platform === "linux" ? ["glibc"] : [];
  const addon = `sone-${platform}-${arch}${libc.length ? "-gnu" : ""}`;
  if (existsSync(join(root, "prebuilt/sone.node"))) {
    const make = ["scripts/release.mjs", "platform", "prebuilt/sone.node"];
    await run(root, "node", ...make, platform, arch, ...libc);
  }
  const packages = await Promise.all([
    pack(root),
    pack(join(root, "prebuilt/npm", addon)),
  ]);

  const wanted = process.argv[2]?.toLowerCase() ?? "";
  const apps = Object.entries(APPS)
    .filter(([name]) => name.toLowerCase().includes(wanted))
    .map(([name, app], index) => ({
      name,
      ...app,
      at: join(work, `${index}`),
    }));
  await Promise.all(
    apps.map(async ({ at, files, tools, ...app }) => {
      const type = "type" in app ? app.type : "module";
      makeApp(at, {
        ...files,
        "package.json": JSON.stringify({ private: true, type }),
      });
      await run(
        at,
        "npm",
        "install",
        "--no-audit",
        "--no-fund",
        ...packages,
        ...tools,
      );
    }),
  );

  const node = join(work, "node");
  makeApp(node, {
    "package.json": '{"type":"module"}',
    "draw.js": drawing,
    "font.ttf": font,
  });
  cpSync(join(apps[0].at, "node_modules"), join(node, "node_modules"), {
    recursive: true,
  });
  const script = `import { readFileSync } from "node:fs"; import { draw } from "./draw.js";
    console.log(JSON.stringify(await draw(readFileSync("font.ttf"))));`;
  writeFileSync(join(node, "run.js"), script);
  for (const engine of ["native", "wasm"]) {
    env.SONE_ENGINE = engine;
    expected[engine] = JSON.parse(await run(node, "node", "run.js"));
  }
  delete env.SONE_ENGINE;

  const failed = [];
  await Promise.all(
    apps.map(async ({ name, at, check }) => {
      try {
        await check(at);
        console.log(`${name}: works without configuration`);
      } catch (error) {
        failed.push(name);
        console.error(`${name}: FAILED\n${error.message}\n`);
      }
    }),
  );
  if (failed.length > 0) process.exitCode = 1;
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
