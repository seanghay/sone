import { expect, test } from "vitest";
import { Column, type PageSize, sone, Text } from "../../src/index.ts";
import { readPdf } from "../fixtures/pdf.ts";

const long = () =>
  Column(
    ...Array.from({ length: 30 }, () =>
      Column().height(100).margin(5).bg("silver"),
    ),
  );

const size = async (page: PageSize) => {
  const [first, ...others] = await sone(long(), { page }).pages();
  for (const other of others) {
    expect([other.width, other.height]).toEqual([first.width, first.height]);
  }
  return [first.width, first.height];
};

test("pages have the size of paper", async () => {
  expect(await size("A4")).toEqual([794, 1123]);
  expect(await size("A4 portrait")).toEqual([794, 1123]);
  expect(await size("A4 landscape")).toEqual([1123, 794]);
  expect(await size("A3")).toEqual([1123, 1587]);
  expect(await size("JIS-B5 landscape")).toEqual([971, 688]);
  expect(await size("Letter")).toEqual([816, 1056]);
  expect(await size("Legal")).toEqual([816, 1344]);
  expect(await size({ width: "4in", height: "6in" })).toEqual([384, 576]);
  expect(await size({ width: 300, height: "100mm" })).toEqual([300, 378]);
  // As in CSS, case does not matter.
  expect(await size("letter LANDSCAPE" as PageSize)).toEqual([1056, 816]);
});

test("a PDF is as large as its paper", async () => {
  // In points, of which there are 72 to the inch.
  for (const [page, width, height] of [
    ["A4", (210 / 25.4) * 72, (297 / 25.4) * 72],
    ["A5 landscape", (210 / 25.4) * 72, (148 / 25.4) * 72],
    ["Letter", 612, 792],
  ] as const) {
    const boxes = readPdf(await sone(long(), { page }).pdf())
      .find(/\/Type\s*\/Page\b(?!s)/)
      .map(({ source }) => source.match(/MediaBox\s*\[([^\]]*)\]/)?.[1]);
    expect(boxes.length).toBeGreaterThan(1);
    for (const box of boxes) {
      const [, , right, top] = (box ?? "").trim().split(/\s+/).map(Number);
      // Within half a pixel, which is an eighth of a millimetre.
      expect(Math.abs(right - width)).toBeLessThan(0.375);
      expect(Math.abs(top - height)).toBeLessThan(0.376);
    }
  }
});

test("margins are inside the page", async () => {
  const seen: number[] = [];
  const config = { page: "A4", margin: "20mm" } as const;
  const node = Column(Column().width("100%").height(10).tag("bar"));
  const pages = await sone(node, {
    ...config,
    footer: ({ totalPages }) => {
      seen.push(totalPages);
      return Text("footer");
    },
  }).pages();
  expect([pages[0].width, pages[0].height]).toEqual([794, 1123]);
  expect(seen.at(-1)).toBe(1);
});

test("an image is the whole document, as wide as the page", async () => {
  const { canvas, metadata } = await sone(long(), {
    page: "A5",
  }).canvasWithMetadata();
  expect([canvas.width, canvas.height]).toEqual([559, 3300]);
  expect(metadata.box).toEqual([0, 0, 559, 3300]);
});

test("refuses pages that make no sense", async () => {
  const pdf = (config: object) => sone(long(), config).pdf();
  for (const page of [
    "A9",
    "A4 sideways",
    "A4 landscape please",
    "",
    7,
    { width: 100 },
    { width: 0, height: 100 },
    { width: -5, height: 100 },
    { width: Number.NaN, height: 100 },
  ]) {
    await expect(pdf({ page }), JSON.stringify(page)).rejects.toThrow(
      /Invalid (page|length)/,
    );
  }
  for (const name of ["width", "height", "pageHeight"]) {
    await expect(pdf({ page: "A4", [name]: 500 })).rejects.toThrow(
      `leave out \`${name}\``,
    );
  }
});
