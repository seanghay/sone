import { expect, test } from "vitest";
import {
  Column,
  Grid,
  PageBreak,
  Path,
  Row,
  type SoneCanvas,
  type SoneNode,
  sone,
  Table,
  TableCell,
  TableRow,
  Text,
} from "../../src/index.ts";

const block = (label: string, height = 70) =>
  Column(Text(label).size(14).color("white"))
    .width(120)
    .height(height)
    .padding(12)
    .bg("#334155");

test("renderPages creates multiple pages from automatic overflow", async () => {
  const pages = await sone(
    Column(block("A", 90), block("B", 90), block("C", 90)).gap(10),
    { width: 320, pageHeight: 100, margin: { left: 20, right: 30 } },
  ).pages();

  expect(pages).toHaveLength(3);
  expect(pages[0].width).toBe(320);
  expect(pages[1].width).toBe(320);
  expect(pages[2].width).toBe(320);
});

test("renderPages respects explicit page breaks and trims the last page", async () => {
  const pages = await sone(
    Column(block("First", 60), PageBreak(), block("Second", 40)),
    { pageHeight: 140, lastPageHeight: "content" },
  ).pages();

  expect(pages).toHaveLength(2);
  expect(pages[0].height).toBe(140);
  expect(pages[1].height).toBe(40);
});

test("dynamic headers and footers receive final page numbers", async () => {
  const headerCalls: Array<{ pageNumber: number; totalPages: number }> = [];
  const footerCalls: Array<{ pageNumber: number; totalPages: number }> = [];

  const pages = await sone(
    Column(block("A", 90), block("B", 90), block("C", 90)).gap(10),
    {
      width: 260,
      pageHeight: 140,
      header: (info) => {
        headerCalls.push(info);
        return Row(Text(`H ${info.pageNumber}/${info.totalPages}`)).height(18);
      },
      footer: (info) => {
        footerCalls.push(info);
        return Row(Text(`F ${info.pageNumber}/${info.totalPages}`)).height(14);
      },
    },
  ).pages();

  expect(pages).toHaveLength(3);
  expect(headerCalls[0]).toEqual({ pageNumber: 1, totalPages: 1 });
  expect(footerCalls[0]).toEqual({ pageNumber: 1, totalPages: 1 });
  expect(headerCalls.slice(-3)).toEqual([
    { pageNumber: 1, totalPages: 3 },
    { pageNumber: 2, totalPages: 3 },
    { pageNumber: 3, totalPages: 3 },
  ]);
  expect(footerCalls.slice(-3)).toEqual([
    { pageNumber: 1, totalPages: 3 },
    { pageNumber: 2, totalPages: 3 },
    { pageNumber: 3, totalPages: 3 },
  ]);
});

test("auto-sized canvas width includes margins when width is omitted", async () => {
  const pages = await sone(Column(block("Only", 60)), {
    pageHeight: 120,
    margin: 12,
  }).pages();

  expect(pages).toHaveLength(1);
  expect(pages[0].width).toBe(144);
});

test("a page starts at text that begins past the end of the last one", async () => {
  const text = Text("After").font("GeistMono").size(20).lineHeight(1);
  const pages = await sone(Column(block("A", 90), text).gap(30), {
    pageHeight: 100,
    lastPageHeight: "content",
  }).pages();

  // No leftover of the gap above the text.
  expect(pages.map((page) => page.height)).toEqual([100, 20]);
});

const solid = (height: number, color = "#ff0000") =>
  Column().size(50, height).bg(color);
const lines = (count: number) =>
  Text(Array.from({ length: count }, (_, i) => `line ${i}`).join("\n"))
    .font("GeistMono")
    .size(10)
    .lineHeight(2);

/** The heights of pages of up to 100 pixels, each ending with its content. */
async function heights(...children: SoneNode[]) {
  const root = Column(...children);
  const config = { pageHeight: 100, lastPageHeight: "content" } as const;
  return (await sone(root, config).pages()).map((page) => page.height);
}

test.each<[string, SoneNode, number?]>([
  ["a plain box", solid(60)],
  ["a drawing", Path("M0 0H50V60H0Z").size(50, 60).fill("red")],
  ["an avoid box", Column(solid(30), solid(30)).pageBreak("avoid")],
  ["a row of a grid", Grid(solid(60), solid(30)).columns(50, 50)],
  ["text turned on its side", lines(1).orientation(90), 36],
])(
  "%s moves to the next page instead of being cut",
  async (_, node, height) => {
    expect(await heights(solid(70), node)).toEqual([100, height ?? 60]);
  },
);

test("a grid breaks between its rows", async () => {
  const cards = [40, 30, 40, 20, 50].map((height) =>
    Column(lines(1), solid(height - 20)).justifyContent("space-between"),
  );
  const grid = Grid(...cards)
    .columns(50, 50)
    .rowGap(10);
  // Rows of 40, 40 and 50. The third starts a page of its own.
  expect(await heights(grid)).toEqual([100, 50]);
});

test("a grid row taller than a page is cut between lines", async () => {
  const grid = Grid(lines(7), lines(2)).columns(80, 80);
  expect(await heights(grid)).toEqual([100, 40]);
});

test("an avoid box taller than a page is cut between lines", async () => {
  const tall = Column(lines(7)).pageBreak("avoid");
  expect(await heights(tall)).toEqual([100, 40]);
});

test("the border of a box stays with its first and last line", async () => {
  const card = (count: number) =>
    Column(lines(count)).padding(10).borderWidth(1).borderColor("black");
  // Only the top edge would fit on the first page.
  expect(await heights(solid(85), card(1))).toEqual([100, 42]);
  // Two lines, and then the last one with the bottom edge.
  expect(await heights(solid(20), card(3))).toEqual([100, 31]);
});

test("plain padding at the end of a page does not make another", async () => {
  const cover = Column(lines(4)).padding(10, 0, 30).bg("#eeeeee");
  expect(await heights(cover)).toEqual([100]);
});

test("a box without anything in it still fills pages", async () => {
  expect(await heights(Column(solid(250)))).toEqual([100, 100, 50]);
  expect(await heights(solid(20), Column().height(500))).toEqual([100]);
});

test("content below the root still gets a page", async () => {
  const root = Column(solid(80), solid(80)).height(90);
  const pages = await sone(root, {
    pageHeight: 100,
    lastPageHeight: "content",
  }).pages();
  expect(pages.map((page) => page.height)).toEqual([100, 80]);
});

test("text that is the root is split over pages", async () => {
  const pages = await sone(lines(7), { pageHeight: 100 }).pages();
  expect(pages).toHaveLength(2);
});

test("what moves to the next page does not show on the one before", async () => {
  const root = Column(solid(70), solid(60, "#0000ff").pageBreak("before")).bg(
    "#00ff00",
  );
  const at = (page: SoneCanvas, y: number) => {
    const start = (y * page.width + 10) * 4;
    return Array.from(page.toBuffer("raw").subarray(start, start + 3));
  };
  const [first, second] = await sone(root, { pageHeight: 100 }).pages();
  expect(at(first, 40)).toEqual([255, 0, 0]);
  // The background of the root goes on to the end of the page.
  expect(at(first, 85)).toEqual([0, 255, 0]);
  expect(at(second, 40)).toEqual([0, 0, 255]);
});

test("a break after the last thing does not add an empty page", async () => {
  expect(await heights(solid(40).pageBreak("after"))).toEqual([40]);
});

test("table rows stay whole, unless they are higher than a page", async () => {
  const table = (...counts: number[]) =>
    Table(...counts.map((count) => TableRow(TableCell(lines(count)))));
  expect(await heights(solid(20), table(1, 2, 3))).toEqual([100, 60]);
  expect(await heights(solid(20), table(7))).toEqual([100, 60]);
});

test("pages without room for content are an error", async () => {
  const content = () => Text("Some text").size(20);
  for (const output of ["pdf", "pages"] as const) {
    await expect(
      sone(content(), { page: "A5", margin: 400 })[output](),
    ).rejects.toThrow(
      "The header, footer and margins take 800 pixels, which leaves no room on a page of 794.",
    );
  }
  const footer = Text("1").size(40);
  await expect(sone(content(), { footer }).pages()).rejects.toThrow(
    "Set `page` or `pageHeight`",
  );
});
