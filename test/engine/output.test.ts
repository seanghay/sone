/**
 * Fonts, and what a canvas can be exported as.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { combineToPdfAsync } from "../../src/canvas/canvas.ts";
import { Column, Font, Row, sone, Text } from "../../src/index.ts";
import type { TextProps } from "../../src/nodes/index.ts";
import { layoutText, measureText } from "../fixtures/paragraph.ts";

const font = async (name: string) =>
  new Uint8Array(
    await readFile(
      fileURLToPath(new URL(`../fixtures/fonts/${name}`, import.meta.url)),
    ),
  );

describe("fonts", () => {
  const width = async (text: string, props: Partial<TextProps> = {}) =>
    (await measureText(text, { font: ["GeistMono"], size: 16, ...props }))
      .width;

  test("measures advances", async () => {
    expect(await width("Hello world")).toBeCloseTo(105.6, 1);
    expect(
      await width("ភាសាខ្មែរ", { font: ["NotoSansKhmer"], size: 24 }),
    ).toBeCloseTo(80.4, 1);
  });

  test("line height does not vary with the text", async () => {
    const height = async (text: string) =>
      (await layoutText([text], Number.NaN, { font: ["GeistMono"] }))[0]
        .paragraph.height;
    expect(await height("i")).toBe(await height("WWWWWWWW"));
  });

  test("applies letterSpacing and wordSpacing", async () => {
    const base = await width("Hello world");
    expect(await width("Hello world", { letterSpacing: 5 })).toBeCloseTo(
      base + 5 * "Hello world".length,
      1,
    );
    expect(await width("Hello world", { wordSpacing: 10 })).toBeCloseTo(
      base + 10,
      1,
    );
  });

  test("drives the wght axis of a variable font", async () => {
    const at = (weight: TextProps["weight"]) =>
      width("Weight", { font: ["GoogleSans"], size: 40, weight });
    const [regular, bold] = [await at(400), await at(700)];
    expect(bold).toBeGreaterThan(regular);
    // CSS keywords work, and values outside the axis are limited to it.
    expect(await at("bold")).toBe(bold);
    expect(await at("normal")).toBe(regular);
    expect(await at(900)).toBe(bold);
    expect(await at(100)).toBe(regular);
  });

  test("selects the right face when a family has several", async () => {
    await Font.load("TwoFace", await font("GeistMono-Regular.ttf"));
    await Font.load("TwoFace", await font("GeistMono-Bold.ttf"));
    const draw = (weight: number) =>
      sone(Text("Bold?").font("TwoFace").size(32).weight(weight)).raw();
    const ink = (pixels: Uint8Array) => pixels.reduce((sum, v) => sum + v, 0);
    expect(ink(await draw(700))).toBeGreaterThan(ink(await draw(400)));
    await Font.unload("TwoFace");
  });

  test("generic families mean the first registered one", async () => {
    const draw = (family: string) =>
      sone(Text("Family").font(family).size(20)).raw();
    const first = Buffer.from(await draw("GoogleSans"));
    for (const family of ["sans-serif", "monospace", "system-ui"]) {
      expect(first.equals(Buffer.from(await draw(family))), family).toBe(true);
    }
  });

  test("falls back to other registered fonts for missing glyphs", async () => {
    // GeistMono has no Khmer. Its missing-glyph boxes would be about 130 wide.
    const khmer = await width("ភាសាខ្មែរ", { size: 24 });
    expect(khmer).toBeGreaterThan(75);
    expect(khmer).toBeLessThan(90);
  });

  test("unloading a family removes it", async () => {
    await Font.load("Temporary", await font("Moul-Regular.ttf"));
    expect(Font.has("Temporary")).toBe(true);
    await Font.unload("Temporary");
    expect(Font.has("Temporary")).toBe(false);
  });

  test("rejects data that is not a font", async () => {
    await expect(Font.load("Bad", new Uint8Array(64))).rejects.toThrow(
      /Failed to parse font/,
    );
  });
});

describe("canvas", () => {
  const sample = () =>
    sone(Row(Column().size(70, 30).bg("#1a66e6")).padding(10).bg("white"));

  test("encodes every raster format", async () => {
    const canvas = await sample().canvas();
    for (const format of ["png", "jpg", "webp"] as const) {
      const bytes = canvas.toBuffer(format, { quality: 0.9 });
      expect(bytes.length, `${format} produced no bytes`).toBeGreaterThan(0);
    }
    const png = Buffer.from(canvas.toBuffer("png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    canvas.delete();
  });

  test("density re-renders at that scale", async () => {
    const canvas = await sample().canvas();
    const once = canvas.toBuffer("raw", { density: 1 });
    const twice = canvas.toBuffer("raw", { density: 2 });
    expect(twice.length).toBe(once.length * 4);
    canvas.delete();
  });

  test("puts drawings on top of each other, also after exporting", async () => {
    const canvas = await sone(Column().size(20, 20).bg("red")).canvas();
    const pixel = (x: number) => {
      const at = (5 * canvas.width + x) * 4;
      return Array.from(canvas.toBuffer("raw").subarray(at, at + 4));
    };
    const cover = async (width: number, color: string) => {
      const node = Column().size(width, 20).bg(color);
      canvas.add((await sone(node).canvas()).picture());
    };
    expect(pixel(5)).toEqual([255, 0, 0, 255]);
    await cover(15, "lime");
    await cover(10, "blue");
    expect([5, 12, 17].map(pixel)).toEqual([
      [0, 0, 255, 255],
      [0, 255, 0, 255],
      [255, 0, 0, 255],
    ]);
  });

  test("a layer keeps the version of it that is for SVG", async () => {
    const page = Text("Faded").font("GeistMono").opacity(0.5);
    const footer = Text("End").font("GeistMono");
    const [canvas] = await sone(page, { pageHeight: 99, footer }).pages();
    const svg = Buffer.from(canvas.toBuffer("svg")).toString();
    expect(svg).toContain("opacity");
    expect(svg).toContain("End");
  });

  test("has no options of skia-canvas", async () => {
    for (const [option, instead] of [
      [{ matte: "white" }, "sone(node, { background })"],
      [{ outline: true }, "stays text"],
      [{ page: 2 }, ".pages()"],
    ] as [object, string][]) {
      await expect(sample().png(option)).rejects.toThrow(instead);
      await expect(sample().pdf(option)).rejects.toThrow(instead);
    }
  });

  test("cannot be drawn on, or used once it is deleted", async () => {
    const canvas = await sample().canvas();
    expect(() => canvas.getContext()).toThrow(/Put a Path in the document/);
    canvas.delete();
    expect(() => canvas.toBuffer("png")).toThrow(/disposed/);
  });
});

describe("vector output", () => {
  const node = () => Text("Vector Text").font("GeistMono").size(24);

  test("PDF text stays selectable with embedded fonts", async () => {
    const pdf = Buffer.from(await sone(node()).pdf()).toString("latin1");
    expect(pdf.startsWith("%PDF")).toBe(true);
    expect(pdf).toContain("/FontFile2");
    expect(pdf).toContain("/Type0");
  });

  test("SVG keeps live text elements", async () => {
    const svg = Buffer.from(await sone(node()).svg()).toString();
    expect(svg).toContain("<svg");
    expect(svg).toContain("Vector Text");
  });

  // A viewer only gets the letters of a text element, and draws them one by one.
  test.each([
    ["a ligature", "GoogleSans", "Office"],
    ["Khmer", "NotoSansKhmer", "ខ្មែរ"],
    ["Arabic", "NotoSansArabic", "مرحبا"],
  ])("SVG has the shapes of %s", async (_, font, text) => {
    const svgOf = async (text: string) =>
      Buffer.from(await sone(Text(text).font(font).size(24)).svg()).toString();
    const svg = await svgOf(text);
    expect(svg).not.toContain("<text");
    expect(svg).toContain("<path");
    // The same from a canvas, which only notes what an SVG needs if it has to.
    const canvas = await sone(Text(text).font(font).size(24)).canvas();
    expect(Buffer.from(canvas.toBuffer("svg")).toString()).toBe(svg);
    expect(await svgOf("12")).toContain("<text");
  });

  test("a right-to-left run is one line", async () => {
    const text = Text("שלום עולם").font("NotoSansHebrew").size(24);
    const svg = Buffer.from(await sone(text.direction("rtl")).svg()).toString();
    expect(svg.match(/<text/g)).toHaveLength(1);
  });

  test("combines canvases into one PDF with a page each", async () => {
    const pages = await Promise.all([1, 2, 3].map(() => sone(node()).canvas()));
    const pdf = Buffer.from(await combineToPdfAsync(pages)).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page[^s]/g)).toHaveLength(3);
    for (const page of pages) page.delete();
  });
});
