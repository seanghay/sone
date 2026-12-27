/**
 * Write docs/api.md, the API reference, from the types and comments in `src`.
 *
 *   node scripts/api.mjs          writes the file
 *   node scripts/api.mjs --check  fails if it is out of date
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const output = join(root, "docs/api.md");

const config = ts.readConfigFile(join(root, "tsconfig.json"), ts.sys.readFile);
const { options } = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
const entries = ["index", "qrcode", "dataset", "shiki"].map((name) =>
  join(root, "src", `${name}.ts`),
);
const program = ts.createProgram(entries, options);
const checker = program.getTypeChecker();

/** Everything an entry exports, by name. */
function exportsOf(path) {
  const module = checker.getSymbolAtLocation(program.getSourceFile(path));
  const symbols = checker.getExportsOfModule(module).map((symbol) => {
    const isAlias = symbol.flags & ts.SymbolFlags.Alias;
    return isAlias ? checker.getAliasedSymbol(symbol) : symbol;
  });
  return new Map(symbols.map((symbol) => [symbol.name, symbol]));
}
const [main, qrcode, dataset, shiki] = entries.map(exportsOf);

const used = new Set();
const declaration = (symbol) => symbol.declarations[0];
const flat = (text) => text.replace(/\s+/g, " ").replace(/^\| /, "").trim();

/** The comment of a declaration: its text, examples and parameters. */
function comment(node) {
  const text = ts.displayPartsToString(
    ts
      .getJSDocCommentsAndTags(node)
      .filter(ts.isJSDoc)
      .slice(-1)
      .flatMap((doc) => [
        { kind: "text", text: ts.getTextOfJSDocComment(doc.comment) ?? "" },
      ]),
  );
  const tags = ts.getJSDocTags(node);
  const body = (tag) =>
    (ts.getTextOfJSDocComment(tag.comment) ?? "")
      .replace(/^```.*$/gm, "")
      .trim();
  return {
    text: text.trim(),
    examples: tags.filter((tag) => tag.tagName.text === "example").map(body),
    params: tags
      .filter(ts.isJSDocParameterTag)
      .map((tag) => [tag.name.getText(), body(tag).replace(/^- /, "")])
      .filter(([, text]) => text !== ""),
    isDeprecated: ts.getJSDocDeprecatedTag(node) != null,
  };
}

/** `NonUndefined<LayoutProps["gap"]>` as the type that `gap` has there. */
function typeText(node) {
  if (node == null) return "";
  let inner = node;
  while (
    ts.isTypeReferenceNode(inner) &&
    inner.typeName.getText() === "NonUndefined"
  ) {
    inner = inner.typeArguments[0];
  }
  if (ts.isIndexedAccessTypeNode(inner)) {
    const name = inner.indexType.getText().slice(1, -1);
    const type = checker.getTypeFromTypeNode(inner.objectType);
    const property = checker.getPropertyOfType(type, name);
    const found = property?.declarations?.find((item) => item.type);
    if (found) return typeText(found.type);
  }
  const text = flat(
    inner
      .getText()
      .replace(/\/\*\*[\s\S]*?\*\//g, "")
      .replace(/ \| \(string & \{\}\)/g, " | string"),
  );
  for (const [name] of text.matchAll(/\b[A-Z]\w+/g)) used.add(name);
  return text;
}

function parameters(node) {
  const signature = node.parameters ? node : node.type;
  return signature.parameters
    .map((item) => {
      const optional = item.questionToken || item.initializer ? "?" : "";
      const rest = item.dotDotDotToken ? "..." : "";
      return `${rest}${item.name.getText()}${optional}: ${typeText(item.type)}`;
    })
    .join(", ");
}

const quote = (text) => text.replace(/\n\s*/g, " ");
const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const code = (text) => `\`\`\`javascript\n${text}\n\`\`\``;

/** The methods in the interface of a builder, as a list. */
function methods(name, skip = []) {
  const { members } = declaration(main.get(name) ?? internal(name));
  const props = main.get(name.replace("Builder", ""));
  const lines = [];
  for (const member of members) {
    const method = member.name.getText();
    if (method === "props" || skip.includes(method)) continue;
    const { text, examples, params, isDeprecated } = comment(member);
    if (isDeprecated) continue;
    let about = text;
    if (about === "" && props) {
      const same = declaration(props).members.find(
        (item) => item.name.getText() === method,
      );
      about = same ? comment(same).text : "";
    }
    const details = params.map(([param, text]) => `\`${param}\`: ${text}.`);
    const all = [sentence(quote(about)), ...details.map(quote)]
      .filter(Boolean)
      .join(" ");
    lines.push(`- **\`.${method}(${parameters(member)})\`** ${all}`.trimEnd());
    for (const example of examples) {
      const dot = /^[a-z]/.test(example) ? "." : "";
      lines.push(`  <br>\`${dot}${quote(example)}\``);
    }
  }
  return lines.join("\n");
}

/** An interface or type that `index.ts` does not export. */
function internal(name) {
  for (const file of program.getSourceFiles()) {
    if (!file.fileName.startsWith(join(root, "src"))) continue;
    for (const item of file.statements) {
      const isType =
        ts.isInterfaceDeclaration(item) || ts.isTypeAliasDeclaration(item);
      if (isType && item.name.text === name) return item.symbol;
    }
  }
  throw new Error(`There is no interface ${name}`);
}

/** A function: how it is called, what it does and how to use it. */
function call(symbol) {
  const node = declaration(symbol);
  const { text, examples, params } = comment(node);
  return [
    `### \`${symbol.name}(${parameters(node)})\``,
    text,
    params.map(([name, text]) => `- \`${name}\`: ${quote(text)}`).join("\n"),
    ...examples.map(code),
  ];
}

/** The fields of an interface of options. */
function fields(name, from = main) {
  const symbol = from.get(name) ?? internal(name);
  const lines = declaration(symbol).members.map((item) => {
    const optional = item.questionToken ? "?" : "";
    const { text } = comment(item);
    const type = item.type ? `: ${typeText(item.type)}` : "";
    const params = item.parameters ? `(${parameters(item)})` : "";
    const line = `- **\`${item.name.getText()}${optional}${params}${type}\`** ${sentence(quote(text))}`;
    return line.trimEnd();
  });
  return lines.join("\n");
}

/** Types are shown as they are written, except lists of names. */
function type(name) {
  const node = declaration(main.get(name) ?? internal(name));
  if (ts.isInterfaceDeclaration(node)) {
    return [`### \`${name}\``, comment(node).text, fields(name)];
  }
  const names = checker.getTypeAtLocation(node).types ?? [];
  const isKeys = /= keyof typeof \w+;/.test(node.getText());
  const text = isKeys
    ? `type ${name} = ${names.map((item) => `"${item.value}"`).join(" | ")};`
    : node
        .getText()
        .replace(/^export /, "")
        .replace("keyof typeof colors | ", "")
        .replace(/ \| \(string & \{\}\)/g, " | string");
  return [`### \`${name}\``, comment(node).text, `\`\`\`ts\n${text}\n\`\`\``];
}

/** What `sone()` returns, from the object literal in `outputs`. */
function outputs() {
  const source = program.getSourceFile(join(root, "src/sone.ts"));
  const node = source.statements.find(
    (item) => ts.isFunctionDeclaration(item) && item.name.text === "outputs",
  );
  const { expression } = node.body.statements.find(ts.isReturnStatement);
  return expression.properties
    .map((item) => {
      const { text } = comment(item);
      const name = item.name.getText();
      return `- **\`.${name}(${parameters(item.initializer)})\`** ${sentence(quote(text))}`.trimEnd();
    })
    .join("\n");
}

const node = (name, builder, note) => [
  ...call(main.get(name)),
  ...(builder ? [note ?? "Its own methods:", methods(builder)] : []),
];

const sections = [
  "# API reference",
  "<!-- Generated from the types in `src` by `npm run docs`. -->",
  "",
  'Every method returns its node, so calls can be chained. Lengths are pixels, or CSS lengths such as `"10mm"` and `"50%"`.',
  "[Rendering](#rendering) · [Nodes](#nodes) · [Methods of every node](#methods-of-every-node) · [Methods of text](#methods-of-text) · [Other entries](#other-entries) · [Metadata](#metadata) · [Types](#types)",

  "## Rendering",
  ...call(main.get("sone")),
  "It returns:",
  outputs(),
  "The `config`:",
  fields("SoneRenderConfig"),
  "The options of images:",
  fields("ExportOptions"),
  "`.pdf()` also takes:",
  fields("PdfOptions"),
  "### `Font`",
  comment(declaration(main.get("Font")).parent.parent).text,
  methods("SoneFonts"),
  ...call(main.get("createSone")),
  ...call(main.get("configureSkia")),

  "## Nodes",
  "Each takes the [methods of every node](#methods-of-every-node) as well, except `Span` and `TextDefault`.",
  ...node("Column", "ColumnPropsBuilder"),
  ...node("Row"),
  ...node("Grid", "GridPropsBuilder"),
  ...node(
    "Text",
    "TextPropsBuilder",
    "Its own methods, next to the [methods of text](#methods-of-text):",
  ),
  ...node("Span"),
  "It has the [methods of text](#methods-of-text), and `.link(url)`.",
  ...node("Link"),
  ...node(
    "TextDefault",
    "TextDefaultPropsBuilder",
    "It has the [methods of text](#methods-of-text), and these of `Text`:",
  ),
  ...node("List", "ListPropsBuilder"),
  ...node("ListItem"),
  ...node("Table", "TablePropsBuilder"),
  ...node("TableRow"),
  ...node("TableCell", "TableCellPropsBuilder"),
  ...node("Photo", "PhotoPropsBuilder"),
  ...node("Path", "PathPropsBuilder"),
  ...node("ClipGroup"),
  ...node("Noise"),
  fields("NoiseOptions"),
  ...node("PageBreak"),

  "## Methods of every node",
  methods("LayoutPropsBuilder"),

  "## Methods of text",
  "Of `Text`, `Span`, `Link` and `TextDefault`.",
  methods("SpanPropsBuilder"),

  "## Other entries",
  '`import { qrcode } from "sone/qrcode"`',
  ...call(qrcode.get("qrcode")),
  '`import { toYoloDataset, toCocoDataset } from "sone/dataset"`',
  ...call(dataset.get("toYoloDataset")),
  "The `options`:",
  fields("YoloExportOptions", dataset),
  ...call(dataset.get("toCocoDataset")),
  "The `options` are those above, and:",
  fields("CocoExportOptions", dataset),
  '`import { createSoneHighlighter } from "sone/shiki"`, after `npm install shiki`',
  ...call(shiki.get("createSoneHighlighter")),
  "`Code()` takes the code, and:",
  fields("CodeOptions", shiki),
];

// Types that the text above names, and those that they name. The nodes and
// options are described above.
const ABOVE =
  /^(NonUndefined|Array|Map|URL|Sone|SoneRenderConfig)$|(Node|Options|Props)$|^SoneMetadata/;
const INSIDE = ["AbsoluteLength", "YoloGranularity", "YoloNodeType"];
const types = [];
for (const name of used) {
  const symbol = main.get(name);
  const node = symbol && declaration(symbol);
  if (!INSIDE.includes(name)) {
    if (ABOVE.test(name) || !node) continue;
    if (ts.isInterfaceDeclaration(node)) fields(name);
    else if (ts.isTypeAliasDeclaration(node)) typeText(node.type);
    else continue;
  }
  types.push(name);
}
sections.push(
  "## Metadata",
  "What `canvasWithMetadata()` gives as `metadata`. It can be written with `JSON.stringify()`. The root is a `SoneMetadata`, and `children` are of the type `SoneMetadataNode`.",
  ...[...main.keys()]
    .filter((name) => name.startsWith("SoneMetadata"))
    .flatMap(type),
);
sections.push("## Types", ...types.sort().flatMap(type));

const document = `${sections.filter(Boolean).join("\n\n")}\n`;

if (process.argv.includes("--check")) {
  const current = existsSync(output) ? readFileSync(output, "utf8") : "";
  if (current.replace(/\r\n/g, "\n") !== document) {
    console.error("docs/api.md is out of date. Run: node scripts/api.mjs");
    process.exit(1);
  }
  console.log("docs/api.md is up to date.");
} else {
  writeFileSync(output, document);
  console.log(`Wrote ${output}`);
}
