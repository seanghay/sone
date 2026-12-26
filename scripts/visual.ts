/**
 * Draw the scenes in `test/visual/scenes/` and compare them with the images and
 * PDFs in `test/visual/expected/`.
 *
 *   npm run test:visual                 every scene
 *   npm run test:visual -- table grid   scenes with these words in their name
 *   npm run test:visual -- --update     accept what is drawn now
 *
 * What differs is left in `test/visual/actual/`, and for images a `.diff.png`
 * there shows the expected one, the new one and where they differ.
 */
import { copyFile, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";
import { Column, Photo, Row, sone } from "../src/index.ts";
import { loadImage } from "../src/render/resources.ts";
import { resetTestFonts } from "../test/fixtures/fonts.ts";
import { ACTUAL } from "../test/visual/utils.ts";

/**
 * How far a color channel may be off, of 255. Processors round differently: the
 * addon and WebAssembly are up to 22 apart where a photo is resized.
 */
const COLOR = 24;
/** How far a number in a PDF or a text file may be off. */
const NUMBER = 0.01;

const visual = (path: string) =>
  fileURLToPath(new URL(`../test/visual/${path}`, import.meta.url));
const SCENES = visual("scenes/");
const EXPECTED = visual("expected/");

/** A message saying how two files differ, or null if they look the same. */
type Difference = string | null;

async function pixelsOf(file: Uint8Array) {
  const image = await loadImage(file);
  const { width, height } = image;
  image.delete();
  const canvas = await sone(Photo(file).size(width, height)).canvas();
  const data = canvas.toBuffer("raw");
  canvas.delete();
  return { width, height, data };
}

async function compareImages(
  name: string,
  expected: Uint8Array,
  actual: Uint8Array,
): Promise<Difference> {
  const [before, after] = [await pixelsOf(expected), await pixelsOf(actual)];
  const { width, height } = before;
  let message = `${after.width}×${after.height}, not ${width}×${height}`;
  const mark = Column().position("absolute").borderWidth(4).borderColor("red");

  if (width === after.width && height === after.height) {
    let count = 0;
    let [left, top, right, bottom] = [width, height, 0, 0];
    for (let at = 0; at < before.data.length; at += 4) {
      const differs = [0, 1, 2, 3].some(
        (i) => Math.abs(before.data[at + i] - after.data[at + i]) > COLOR,
      );
      if (!differs) continue;
      count++;
      const x = (at / 4) % width;
      const y = Math.floor(at / 4 / width);
      [left, right] = [Math.min(left, x), Math.max(right, x)];
      [top, bottom] = [Math.min(top, y), Math.max(bottom, y)];
    }
    if (count === 0) return null;
    message = `${count} pixels differ, from (${left}, ${top}) to (${right}, ${bottom})`;
    mark.left(left - 8).top(top - 8);
    mark.size(right - left + 17, bottom - top + 17);
  }

  const diff = Row(
    Photo(expected).size(width, height),
    Column(Photo(actual).size(after.width, after.height), mark),
  );
  await writeFile(
    join(ACTUAL, `${name}.diff.png`),
    await sone(diff.gap(16).bg("#888")).png(),
  );
  return message;
}

/**
 * Whether two texts are the same apart from the rounding of numbers, and from
 * the ID of a PDF/A file, which is made from them.
 */
function sameText(expected: string, actual: string): boolean {
  const words = (text: string) =>
    text.replace(/uuid:[\da-f-]{36}/g, "uuid").split(/\s+/);
  const [a, b] = [words(expected), words(actual)];
  const near = (x: string, y: string) =>
    x === y || Math.abs(Number(x) - Number(y)) <= NUMBER;
  return a.length === b.length && a.every((token, i) => near(token, b[i]));
}

/** A PDF's objects without their streams, and the streams, decompressed. */
function readPdf(file: Buffer) {
  const text = file.toString("latin1");
  const streams: { image: boolean; masked: boolean; data: Buffer }[] = [];
  const header = /<<(?:(?!endobj).)*?\/Length (\d+).*?>>\s*stream\r?\n/gs;
  let objects = "";
  let at = 0;
  for (let match = header.exec(text); match; match = header.exec(text)) {
    const [dictionary, length] = match;
    const end = header.lastIndex + Number(length);
    const data = file.subarray(header.lastIndex, end);
    streams.push({
      image: dictionary.includes("/Subtype /Image"),
      masked: dictionary.includes("/SMask"),
      data: dictionary.includes("/FlateDecode") ? inflateSync(data) : data,
    });
    // How well a stream was compressed does not matter.
    objects += text.slice(at, header.lastIndex).replace(/\/Length \d+/g, "");
    at = header.lastIndex = end;
  }
  // The table of byte offsets at the end does not matter either.
  return { objects: objects + text.slice(at).split(/\bxref\b/)[0], streams };
}

function comparePdfs(expected: Buffer, actual: Buffer): Difference {
  const [before, after] = [readPdf(expected), readPdf(actual)];
  if (!sameText(before.objects, after.objects)) return "its objects differ";
  const index = before.streams.findIndex(({ image, masked, data }, i) => {
    const other = after.streams[i].data;
    if (!image) {
      return !sameText(data.toString("latin1"), other.toString("latin1"));
    }
    // Skia writes the opacity of an image right after its colors. The color of
    // a pixel that can hardly be seen is mostly rounding.
    const opacity = masked ? before.streams[i + 1].data : null;
    const seen = (at: number) =>
      opacity == null ? 1 : opacity[Math.floor(at / 3)] / 255;
    return (
      data.length !== other.length ||
      data.some((byte, at) => Math.abs(byte - other[at]) * seen(at) > COLOR)
    );
  });
  return index < 0 ? null : `stream ${index + 1} differs`;
}

async function compare(name: string): Promise<Difference> {
  const actual = await readFile(join(ACTUAL, name));
  const expected = await readFile(join(EXPECTED, name)).catch(() => null);
  if (expected == null) return "it is new";
  if (expected.equals(actual)) return null;
  if (name.endsWith(".pdf")) return comparePdfs(expected, actual);
  if (name.endsWith(".txt")) {
    return sameText(String(expected), String(actual)) ? null : "it differs";
  }
  return compareImages(name, expected, actual);
}

const args = process.argv.slice(2);
const update = args.includes("--update");
const words = args.filter((arg) => arg !== "--update");
const scenes = (await readdir(SCENES))
  .filter((file) => file.endsWith(".ts"))
  .filter((file) => !words.length || words.some((word) => file.includes(word)))
  .sort();
if (scenes.length === 0) throw new Error(`No scene matches ${words.join(" ")}`);

await rm(ACTUAL, { recursive: true, force: true });
for (const scene of scenes) {
  console.log(scene);
  // Some scenes register fonts of their own, which others must not get.
  await resetTestFonts();
  await import(new URL(`../test/visual/scenes/${scene}`, import.meta.url).href);
}

const drawn = await readdir(ACTUAL);
const problems = new Map<string, string>();
for (const name of drawn) {
  const difference = await compare(name);
  if (difference == null) await rm(join(ACTUAL, name));
  else problems.set(name, difference);
}
if (words.length === 0) {
  for (const name of await readdir(EXPECTED)) {
    if (!drawn.includes(name)) problems.set(name, "no scene draws it");
  }
}

if (problems.size === 0) {
  console.log(`\nAs expected: ${drawn.length} drawn, none differ.`);
} else if (update) {
  for (const name of problems.keys()) {
    if (drawn.includes(name)) {
      await copyFile(join(ACTUAL, name), join(EXPECTED, name));
    } else {
      await rm(join(EXPECTED, name));
    }
  }
  await rm(ACTUAL, { recursive: true });
  console.log(`\nUpdated ${[...problems.keys()].join(", ")}`);
} else {
  console.error("\nNot as expected:");
  for (const [name, problem] of problems)
    console.error(`  ${name}: ${problem}`);
  console.error(
    "\nCompare test/visual/actual/ with test/visual/expected/. If the change is meant, run `npm run test:visual -- --update`.",
  );
  process.exitCode = 1;
}
