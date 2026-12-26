/**
 * Drawing by hand and output formats: `SoneCanvas`, `SonePath` and `getSkia()`.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";
import { combineToPdfAsync } from "../../src/canvas/canvas.ts";
import type { SkiaKit } from "../../src/canvas/kit.ts";
import {
  Column,
  Font,
  getSkia,
  render,
  SoneCanvas,
  SonePath,
  sone,
  Text,
} from "../../src/index.ts";
import type { TextProps } from "../../src/nodes/index.ts";
import { layoutText, measureText } from "../fixtures/paragraph.ts";

const font = async (name: string) =>
  new Uint8Array(
    await readFile(
      fileURLToPath(new URL(`../fixtures/fonts/${name}`, import.meta.url)),
    ),
  );

let skia: SkiaKit;
beforeAll(async () => {
  skia = await getSkia();
});

const paint = (red: number, green: number, blue: number) => {
  const result = new skia.Paint();
  result.setColor(skia.Color(red, green, blue));
  return result;
};

const pixel = (canvas: SoneCanvas, x: number, y: number) => {
  const at = (y * canvas.width + x) * 4;
  return Array.from(canvas.toBuffer("raw").subarray(at, at + 4));
};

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

  test("generic and unknown families mean the first registered one", async () => {
    const draw = (family: string) =>
      sone(Text("Family").font(family).size(20)).raw();
    const first = Buffer.from(await draw("GoogleSans"));
    for (const family of ["sans-serif", "monospace", "NoSuchFont"]) {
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

describe("paths", () => {
  test("builds from SVG strings and imperatively", () => {
    const canvas = new SoneCanvas(20, 20);
    canvas
      .getCanvas()
      .drawPath(new SonePath("M0 0 L10 0 L10 10 Z").path, paint(255, 0, 0));
    const built = new SonePath()
      .moveTo(20, 20)
      .lineTo(10, 20)
      .lineTo(20, 10)
      .closePath();
    canvas.getCanvas().drawPath(built.path, paint(0, 0, 255));
    expect(pixel(canvas, 8, 2)).toEqual([255, 0, 0, 255]);
    expect(pixel(canvas, 18, 18)).toEqual([0, 0, 255, 255]);
    expect(pixel(canvas, 2, 15)).toEqual([0, 0, 0, 0]);
    expect(() => new SonePath("definitely not a path")).toThrow();
  });

  test("withFillType copies rather than changing the shared path", () => {
    const squares = new SonePath().rect(0, 0, 20, 20).rect(5, 5, 10, 10);
    const draw = (path: SonePath) => {
      const canvas = new SoneCanvas(20, 20);
      canvas.getCanvas().drawPath(path.path, paint(0, 0, 0));
      return pixel(canvas, 10, 10)[3];
    };
    const evenOdd = squares.withFillType("evenodd");
    expect(draw(evenOdd)).toBe(0);
    expect(draw(squares)).toBe(255);
  });
});

describe("canvas", () => {
  function sample(): SoneCanvas {
    const canvas = new SoneCanvas(300, 120);
    const target = canvas.getCanvas();
    target.drawRect(skia.LTRBRect(0, 0, 300, 120), paint(255, 255, 255));
    target.drawRect(skia.LTRBRect(10, 10, 80, 40), paint(26, 102, 230));
    return canvas;
  }

  test("draws over a rendered document, and again after exporting", async () => {
    const canvas = await render<SoneCanvas>(Column().size(20, 20).bg("red"));
    canvas.getCanvas().drawRect(skia.XYWHRect(0, 0, 10, 20), paint(0, 255, 0));
    expect(pixel(canvas, 5, 5)).toEqual([0, 255, 0, 255]);
    expect(pixel(canvas, 15, 5)).toEqual([255, 0, 0, 255]);
    canvas.getCanvas().drawRect(skia.XYWHRect(10, 0, 10, 20), paint(0, 0, 255));
    expect(pixel(canvas, 5, 5)).toEqual([0, 255, 0, 255]);
    expect(pixel(canvas, 15, 5)).toEqual([0, 0, 255, 255]);
    canvas.delete();
    expect(() => canvas.getCanvas()).toThrow(/disposed/);
  });

  test("transforms, clips, gradients and filters", () => {
    const canvas = new SoneCanvas(40, 40);
    const target = canvas.getCanvas();
    target.save();
    target.translate(20, 0);
    target.clipRect(skia.LTRBRect(0, 0, 10, 40), skia.ClipOp.Intersect, true);
    const fill = new skia.Paint();
    fill.setShader(
      skia.Shader.MakeLinearGradient(
        [0, 0],
        [0, 40],
        [skia.Color(255, 0, 0), skia.Color(0, 0, 255)],
        [0, 1],
        skia.TileMode.Clamp,
      ),
    );
    target.drawRect(skia.LTRBRect(0, 0, 20, 40), fill);
    target.restore();
    expect(pixel(canvas, 25, 0)[0]).toBeGreaterThan(240);
    expect(pixel(canvas, 25, 39)[2]).toBeGreaterThan(240);
    expect(pixel(canvas, 35, 20)[3]).toBe(0);
    expect(pixel(canvas, 5, 20)[3]).toBe(0);

    const soft = paint(0, 0, 0);
    soft.setImageFilter(
      skia.ImageFilter.MakeBlur(3, 3, skia.TileMode.Decal, null),
    );
    // Exporting finished the first recording, so ask for the canvas again.
    canvas.getCanvas().drawRect(skia.LTRBRect(0, 0, 8, 40), soft);
    expect(pixel(canvas, 10, 20)[3]).toBeGreaterThan(0);
  });

  test("encodes every raster format", () => {
    const canvas = sample();
    for (const format of ["png", "jpg", "webp"] as const) {
      const bytes = canvas.toBuffer(format, { quality: 0.9 });
      expect(bytes.length, `${format} produced no bytes`).toBeGreaterThan(0);
    }
    const png = Buffer.from(canvas.toBuffer("png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    canvas.delete();
  });

  test("density re-renders at that scale", () => {
    const canvas = sample();
    const once = canvas.toBuffer("raw", { density: 1 });
    const twice = canvas.toBuffer("raw", { density: 2 });
    expect(twice.length).toBe(once.length * 4);
    canvas.delete();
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

  test("a right-to-left run is one line", async () => {
    const text = Text("שלום עולם").font("NotoSansHebrew").size(24);
    const svg = Buffer.from(await sone(text.baseDir("rtl")).svg()).toString();
    expect(svg.match(/<text/g)).toHaveLength(1);
  });

  test("combines canvases into one PDF with a page each", async () => {
    const pages = await Promise.all(
      [1, 2, 3].map(() => render<SoneCanvas>(node())),
    );
    const pdf = Buffer.from(await combineToPdfAsync(pages)).toString("latin1");
    expect(pdf.match(/\/Type\s*\/Page[^s]/g)).toHaveLength(3);
    for (const page of pages) page.delete();
  });
});
