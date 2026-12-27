/**
 * Run the examples, and every ```javascript block of the documentation: each
 * has to work and give no warnings. A block can use the fonts and constants of
 * those before it on the page. Blocks marked ```js are not run, as they are for
 * browsers. Needs `npm run build` and an engine.
 *
 *   node scripts/test-docs.mjs
 */
import { execFile } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const failures = [];
const { log } = console;

/** The files that the blocks load, and what they are. */
const FILES = {
  "fonts/Inter.ttf": "fonts/GoogleSans-VariableFont_GRAD,opsz,wght.ttf",
  "Inter-Regular.ttf": "fonts/GeistMono-Regular.ttf",
  "Inter-Bold.ttf": "fonts/GeistMono-Bold.ttf",
  "Inter-Italic.ttf": "fonts/GeistMono-Regular.ttf",
  "Old-Regular.ttf": "fonts/GeistMono-Regular.ttf",
  "Old-Bold.ttf": "fonts/GeistMono-Bold.ttf",
  "NotoSansKhmer.ttf": "fonts/NotoSansKhmer.ttf",
  "Moul.ttf": "fonts/Moul-Regular.ttf",
  "NotoSansJP.ttf": "fonts/NotoSansJP-subset.ttf",
  "lake.jpg": "images/kouprey.jpg",
  "chart.png": "images/kouprey.jpg",
};

/** What blocks use without saying what it is. */
const GIVEN = `
  const words = "Some words of a longer article. ";
  globalThis.article ??= words.repeat(60);
  globalThis.more ??= words.repeat(20);
  globalThis.cards ??= [1, 2, 3].map((n) => Text(\`Card \${n}\`));
  globalThis.sidebar ??= Text("Menu");
  globalThis.main ??= Text("Main");
  globalThis.report ??= Text(article);
`;

/** A block as a module that also draws the nodes in it. */
function toModule(source, names) {
  const file = ts.createSourceFile("a.mjs", source, ts.ScriptTarget.Latest);
  const declared = new Set();
  const drawn = [];
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement)) {
      const bindings = statement.importClause?.namedBindings;
      for (const { name } of bindings?.elements ?? []) declared.add(name.text);
    } else if (ts.isVariableStatement(statement)) {
      for (const { name } of statement.declarationList.declarations) {
        if (!ts.isIdentifier(name)) continue;
        declared.add(name.text);
        const { text } = name;
        drawn.push([statement.end, `\nawait show(${text}, "${text}");`]);
      }
    } else if (ts.isExpressionStatement(statement)) {
      const { expression } = statement;
      drawn.push([statement.end, ");"]);
      drawn.push([expression.end, ""]);
      drawn.push([expression.getStart(file), "await show("]);
    }
  }
  let body = source;
  for (const [at, text] of drawn.sort(([a], [b]) => b - a)) {
    const isEnd = text === ");" && body[at - 1] === ";";
    body = body.slice(0, isEnd ? at - 1 : at) + text + body.slice(at);
  }
  const imported = names.filter((name) => !declared.has(name));
  return `import { ${imported.join(", ")} } from "sone";
import { sone as drawNode } from "sone";
{${GIVEN}}
async function show(value, name) {
  if (name) globalThis[name] = value;
  if (value?.props && value.type) await drawNode(value).png();
}
${body}`;
}

async function runBlocks(folder) {
  mkdirSync(join(folder, "fonts"));
  mkdirSync(join(folder, "node_modules"));
  symlinkSync(root, join(folder, "node_modules/sone"), "junction");
  for (const [name, from] of Object.entries(FILES)) {
    copyFileSync(join(root, "test/fixtures", from), join(folder, name));
  }
  process.chdir(folder);
  const sone = await import(pathToFileURL(join(root, "dist/index.mjs")).href);
  const names = Object.keys(sone);
  const warnings = [];
  console.warn = (...args) => warnings.push(args.join(" "));

  const guides = readdirSync(join(root, "docs")).filter(
    (name) => name.endsWith(".md") && name !== "api.md",
  );
  let count = 0;
  const pages = [
    "README.md",
    "MIGRATION.md",
    ...guides.map((n) => `docs/${n}`),
  ];
  for (const page of pages) {
    const text = readFileSync(join(root, page), "utf8");
    const globals = new Set(Object.keys(globalThis));
    sone.Font.reset();
    await sone.Font.load("Default", "fonts/Inter.ttf");
    await sone.Font.load("NotoSansJP", "NotoSansJP.ttf");
    for (const match of text.matchAll(
      /^( *)```javascript\n([\s\S]*?)^ *```/gm,
    )) {
      const line = text.slice(0, match.index).split("\n").length + 1;
      const file = join(folder, `block-${++count}.mjs`);
      warnings.length = 0;
      console.log = () => {};
      try {
        writeFileSync(file, toModule(match[2], names));
        await import(pathToFileURL(file).href);
        // The Japanese font of the tests has only a few letters.
        const isSubset = match[2].includes("NotoSansJP");
        const seen = warnings.filter(
          (text) => !(isSubset && text.includes("None of the loaded fonts")),
        );
        if (seen.length > 0) throw new Error(seen.join("\n"));
      } catch (error) {
        failures.push(`${page}:${line}\n${error.message}`);
      }
      console.log = log;
    }
    for (const name of Object.keys(globalThis)) {
      if (!globals.has(name)) delete globalThis[name];
    }
  }
  log(`${count} blocks in ${pages.length} pages`);
}

async function runExamples() {
  const names = readdirSync(join(root, "examples")).filter(
    (name) => name.endsWith(".js") && name !== "fixtures.js",
  );
  const run = async (name) => {
    const args = [join(root, "examples", name)];
    try {
      const { stderr } = await promisify(execFile)(process.execPath, args);
      if (stderr.includes("[sone]")) throw new Error(stderr);
    } catch (error) {
      failures.push(`examples/${name}\n${error.message}`);
    }
  };
  const queue = [...names];
  const worker = async () => {
    for (let name = queue.pop(); name; name = queue.pop()) await run(name);
  };
  const workers = Math.min(4, availableParallelism());
  await Promise.all(Array.from({ length: workers }, worker));
  log(`${names.length} examples`);
}

const folder = mkdtempSync(join(tmpdir(), "sone-docs-"));
try {
  await Promise.all([runBlocks(folder), runExamples()]);
} finally {
  process.chdir(root);
  unlinkSync(join(folder, "node_modules/sone"));
  rmSync(folder, { recursive: true });
}
if (failures.length > 0) {
  console.error(`\n${failures.join("\n\n")}`);
  process.exitCode = 1;
}
