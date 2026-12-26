import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import {
  Column,
  createSone,
  Font,
  type SoneNode,
  sone,
  Text,
} from "../../src/index.ts";
import { registerTestFonts } from "../fixtures/fonts.ts";

const path = (file: string) =>
  fileURLToPath(new URL(`../fixtures/fonts/${file}`, import.meta.url));
const MONO = path("GeistMono-Regular.ttf");
const KHMER = path("NotoSansKhmer.ttf");

const page = (lines = 3): SoneNode =>
  Column(
    ...Array.from({ length: lines }, (_, i) =>
      Text(`Line ${i} with some words សួស្តីពិភពលោក`).size(12),
    ),
  ).width(400);

test("renders like the shared renderer", async () => {
  const own = await createSone({ fonts: { GeistMono: MONO } });
  const node = () => Text("Hello").font("GeistMono").size(30);
  expect(await own(node()).png()).toEqual(await sone(node()).png());
  own.dispose();
});

test("fonts are not shared", async () => {
  await registerTestFonts();
  const a = await createSone({ fonts: { OnlyA: MONO } });
  const b = await createSone();
  expect(a.fonts.has("OnlyA")).toBe(true);
  expect(b.fonts.has("OnlyA")).toBe(false);
  expect(Font.has("OnlyA")).toBe(false);
  await expect(b(page()).png()).rejects.toThrow(/No fonts registered/);
  await b.fonts.load("OnlyB", KHMER);
  expect(await b(page()).png()).not.toEqual(await a(page()).png());
  a.fonts.reset();
  expect(a.fonts.has("OnlyA")).toBe(false);
  expect(Font.has("GeistMono")).toBe(true);
  for (const own of [a, b]) own.dispose();
});

test("the first font given is the default, however long each takes", async () => {
  const bytes = new Uint8Array(await readFile(MONO));
  const own = await createSone({ fonts: { Slow: KHMER, Fast: bytes } });
  const text = (font?: string) => {
    const node = Text("Hello").size(30);
    return own(font ? node.font(font) : node).png();
  };
  expect(await text()).toEqual(await text("Slow"));
  expect(await text()).not.toEqual(await text("Fast"));
  own.dispose();
});

test("a font that fails to load rejects", async () => {
  const bad = new Uint8Array([1, 2, 3]);
  await expect(createSone({ fonts: { Bad: bad } })).rejects.toThrow(/parse/);
  const own = await createSone();
  await expect(own.fonts.load("Bad", bad)).rejects.toThrow(/parse/);
  expect(own.fonts.has("Bad")).toBe(false);
  own.dispose();
});

test("changing fonts does not disturb renders in progress", async () => {
  const own = await createSone({ fonts: { A: MONO, B: KHMER } });
  const pixels = async (change?: () => Promise<void>) => {
    const pages = own(page(100), {
      pageHeight: 300,
      footer: Text("Footer ខ្មែរ"),
    }).pages();
    if (change) await change();
    return (await pages).map((canvas) => canvas.toBuffer("raw"));
  };
  const expected = await pixels();
  for (const turns of [0, 1, 2, 3, 5]) {
    const changed = await pixels(async () => {
      for (let i = 0; i < turns; i++) await new Promise(setImmediate);
      await own.fonts.load("C", MONO);
      await own.fonts.unload("C");
    });
    expect(changed.length).toBe(expected.length);
    for (const [i, image] of changed.entries()) {
      expect(Buffer.compare(image, expected[i])).toBe(0);
    }
  }
  own.dispose();
});

test("renders in progress outlive the renderer", async () => {
  const own = await createSone({ fonts: { A: MONO } });
  const pending = own(page(50)).png();
  await new Promise(setImmediate);
  own.dispose();
  own.dispose();
  // Either it had begun, or it is refused: never a crash or a hang.
  await pending.then(
    (png) => expect(png.length).toBeGreaterThan(0),
    (error) => expect(String(error)).toMatch(/disposed/),
  );
  await expect(own(page()).png()).rejects.toThrow(/disposed/);
  expect(own.fonts.has("A")).toBe(false);
});

test("several renderers work at once and agree", async () => {
  const renderers = await Promise.all(
    Array.from({ length: 4 }, () => createSone({ fonts: { A: MONO } })),
  );
  const images = await Promise.all(
    renderers.flatMap((own) => [own(page(60)).png(), own(page(60)).png()]),
  );
  for (const image of images) expect(image).toEqual(images[0]);
  for (const own of renderers) own.dispose();
});

const native = (process.env.SONE_ENGINE ?? "native") === "native";

test.runIf(native)("layout leaves the main thread free", async () => {
  const own = await createSone({ fonts: { A: MONO, B: KHMER } });
  let done = false;
  const pending = own(page(4000)).canvas();
  pending.then(() => {
    done = true;
  });
  let turns = 0;
  while (!done) {
    await new Promise(setImmediate);
    turns++;
  }
  // On the main thread it would take a handful, whatever the length.
  expect(turns).toBeGreaterThan(50);
  own.dispose();
});

// Straight on the addon, as a plain Node.js process cannot load the sources.
test.runIf(native)(
  "a process can end in the middle of a render",
  () => {
    const addon = JSON.stringify(
      fileURLToPath(new URL("../../prebuilt/sone.node", import.meta.url)),
    );
    const setup = `
    const engine = require(${addon});
    process.once("exit", () => engine.shutdown());
    const { readFileSync } = require("node:fs");
    const { Worker } = require("node:worker_threads");
    const font = readFileSync(${JSON.stringify(MONO)});
    const json = JSON.stringify({
      styles: [],
      root: {
        id: 1,
        type: "text",
        props: { size: 12, font: ["A"] },
        children: ["many words to lay out ".repeat(20000)],
      },
    });
    const pause = (ms) => new Promise((done) => setTimeout(done, ms));
    const start = async () => {
      const fonts = new engine.NativeFonts();
      await fonts.register("A", font);
      return () => fonts.layout(json, [], 300);
    };`;
    const inWorker = JSON.stringify(
      `${setup} start().then((work) => { work(); work(); });`,
    );
    for (const body of [
      "const work = await start(); work(); work(); await pause(5); process.exit(0);",
      "const work = await start(); await work(); process.exit(0);",
      // An idle thread must not keep the process alive.
      "const work = await start(); await work();",
      `for (const ms of [0, 20, 40, 60]) {
      const worker = new Worker(${inWorker}, { eval: true });
      await pause(ms);
      await worker.terminate();
    }`,
      `new Worker(${inWorker}, { eval: true }); await pause(60); process.exit(0);`,
    ]) {
      const { status, signal, stderr } = spawnSync(
        process.execPath,
        ["-e", `${setup} (async () => { ${body} })();`],
        { encoding: "utf8", timeout: 20_000 },
      );
      expect({ body, status, signal, stderr }).toEqual({
        body,
        status: 0,
        signal: null,
        stderr: "",
      });
    }
  },
  30_000,
);
