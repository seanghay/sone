import { describe, expect, test } from "vitest";
import {
  Column,
  type ColumnNode,
  Grid,
  Path,
  Row,
  type SoneNode,
  sone,
  Text,
  type TextNode,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";
import { readPdf } from "../fixtures/pdf.ts";
import { inkOf, pixelsOf } from "../fixtures/pixels.ts";

const at = (node: ColumnNode | TextNode, top: number, left = top) =>
  Column(node.position("absolute").top(top).left(left)).size(60);
const letter = () => Text("H").font("GeistMono").size(20);

describe("positions", () => {
  test("text is where it was put", async () => {
    const { top, left } = await inkOf(sone(at(letter(), 10)));
    for (const by of [0.25, 0.5, 0.75, 1]) {
      const ink = await inkOf(sone(at(letter(), 10 + by)));
      expect(ink.top - top).toBeCloseTo(by, 1);
      expect(ink.left - left).toBeCloseTo(by, 1);
    }
  });

  test("gaps, margins and padding can be parts of a pixel", async () => {
    const top = async (node: SoneNode) => (await inkOf(sone(node))).top;
    const start = await top(Column(letter()));
    for (const node of [
      Column(letter()).paddingTop(3.25),
      Column(letter().marginTop(3.25)),
      Column(Column(), letter()).gap(3.25),
      Column(Column().height(3.25), letter()),
      Column(Column(Column(letter()).paddingTop(1.25)).paddingTop(2)),
    ]) {
      expect((await top(node)) - start).toBeCloseTo(3.25, 1);
    }
  });

  test("many small steps add up to what they should", async () => {
    const row = () => Column().height(7.3);
    const rows = Array.from({ length: 100 }, row);
    const { children = [] } = await metadataOf(Column(...rows));
    expect(children[99].box[1]).toBeCloseTo(99 * 7.3, 1);
  });

  test("boxes have sharp edges at any density", async () => {
    for (const density of [1, 1.5, 2, 3]) {
      for (const by of [0.2, 0.37, 0.5, 0.81]) {
        const node = at(Column().size(20.4).bg("black"), 10 + by);
        const raw = await sone(node).raw({ density });
        const shades = new Set<number>();
        for (let i = 3; i < raw.length; i += 4) shades.add(raw[i]);
        expect([...shades].sort((a, b) => a - b)).toEqual([0, 255]);
      }
    }
  });

  test("and are where they were put, to a pixel of the image", async () => {
    for (const density of [1, 2, 4]) {
      const node = at(Column().size(20).bg("black"), 10.4);
      const raw = await sone(node).raw({ density });
      const first = raw.findIndex((value, i) => i % 4 === 3 && value > 0);
      const top = Math.floor(first / 4 / (60 * density)) / density;
      expect(Math.abs(top - 10.4)).toBeLessThanOrEqual(0.5 / density);
    }
  });

  test("neighbours touch", async () => {
    const cells = Array.from({ length: 9 }, () => Column().flex(1).bg("black"));
    for (const density of [1, 2, 3]) {
      const node = Row(...cells).size(100, 5);
      const raw = await sone(node).raw({ density });
      for (let i = 3; i < raw.length; i += 4) expect(raw[i]).toBe(255);
    }
  });

  test("thin boxes do not vanish", async () => {
    for (const y of [3, 3.2, 3.5, 3.8]) {
      const node = at(Column().size(20, 0.3).bg("black"), y);
      const pixel = await pixelsOf(sone(node));
      const rows = [2, 3, 4, 5].filter((row) => pixel(10, row)[3] === 255);
      expect(rows).toHaveLength(1);
    }
  });

  test("an image is as large as its content", async () => {
    for (const [width, density, pixels] of [
      [100.4, 1, 100],
      [100.6, 1, 101],
      [100.4, 2, 201],
      [0.2, 1, 1],
    ]) {
      const node = Column().size(width, 10).bg("black");
      const raw = await sone(node).raw({ density });
      expect(raw.length).toBe(pixels * 10 * density * 4);
      for (let i = 3; i < raw.length; i += 4) expect(raw[i]).toBe(255);
    }
  });

  test("a page as large as its text has room for it", async () => {
    const { width, height } = await sone(letter()).canvas();
    expect(Number.isInteger(width) && Number.isInteger(height)).toBe(true);
    const ink = await inkOf(sone(letter()));
    expect(ink.right).toBeLessThanOrEqual(width);
  });

  test("PDFs have them exactly", async () => {
    const node = at(Column().size(20.4, 11.3).bg("black"), 10.3, 7.7);
    const { objects } = readPdf(await sone(node).pdf());
    const drawn = objects.map(({ stream }) => stream ?? "").join("\n");
    const [, x, y, width, height] =
      drawn.match(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re\s*\nf/) ?? [];
    expect(Number(x)).toBeCloseTo(7.7, 2);
    expect(Number(y)).toBeCloseTo(10.3, 2);
    expect(Number(width)).toBeCloseTo(20.4, 2);
    expect(Number(height)).toBeCloseTo(11.3, 2);
  });

  test("paths, grids and boxes in text have them too", async () => {
    const { children = [] } = await metadataOf(
      Column(
        Path("M0 0 L10 0 L10 10 Z").marginLeft(1.3),
        Grid(Column().height(5)).columns(20.7).marginLeft(2.6),
        Text("ab", Column().size(4.4, 3.2)).font("GeistMono").marginLeft(0.4),
      ),
    );
    const [path, grid, text] = children;
    expect(path.box.slice(0, 3)).toEqual([1.3, 0, 10]);
    expect(grid.box[0]).toBe(2.6);
    expect(grid.children?.[0].box[2]).toBe(20.7);
    expect(text.box[0]).toBe(0.4);
    expect(text.children?.[0].box[2]).toBe(4.4);
  });
});

test("a canvas has no part of a pixel left over at its edges", async () => {
  const node = () => Column().size(100.4, 50.7).bg("black");
  const canvases = [
    await sone(node()).canvas(),
    ...(await sone(node(), { width: 100.4, pageHeight: 50.7 }).pages()),
    ...(await sone(node(), { width: 133.33, pageHeight: 20.7 }).pages()),
  ];
  expect(canvases.length).toBeGreaterThan(4);
  for (const canvas of canvases.slice(0, 2)) {
    expect([canvas.width, canvas.height]).toEqual([100, 51]);
    for (const density of [1, 2, 3]) {
      const raw = canvas.toBuffer("raw", { density });
      for (let i = 3; i < raw.length; i += 4) expect(raw[i]).toBe(255);
    }
  }
  // What is drawn at once has the size it was given.
  const image = await sone(node()).raw({ density: 2 });
  expect(image.length).toBe(201 * 101 * 4);
  for (let i = 3; i < image.length; i += 4) expect(image[i]).toBe(255);
});

describe("pages with parts of pixels", () => {
  const rows = (count: number, height: number) =>
    Column(
      ...Array.from({ length: count }, (_, index) =>
        Column(Column().height(5).bg("black")).height(height).tag(`${index}`),
      ),
    );

  test("nothing is lost or drawn twice", async () => {
    // 27 rows of 10.35 fit on a page of 280.
    const pages = await sone(rows(80, 10.35), {
      width: 100,
      pageHeight: 280,
    }).pages();
    expect(pages).toHaveLength(3);
    for (const page of pages) {
      const raw = page.toBuffer("raw");
      const lines: boolean[] = [];
      for (let y = 0; y < 280; y++) {
        const row = raw.subarray(y * 400, (y + 1) * 400);
        lines.push(row.some((value, i) => i % 4 === 3 && value > 127));
      }
      const starts = lines.filter((dark, y) => dark && !lines[y - 1]).length;
      expect(starts).toBe(page === pages[2] ? 26 : 27);
    }
  });

  test("content that is exactly as high as the page fits", async () => {
    for (const height of [10.1, 33.3, 12.7]) {
      const config = { width: 100, pageHeight: height * 7 };
      expect(await sone(rows(7, height), config).pages()).toHaveLength(1);
      expect(await sone(rows(14, height), config).pages()).toHaveLength(2);
      expect(await sone(rows(15, height), config).pages()).toHaveLength(3);
    }
  });
});
