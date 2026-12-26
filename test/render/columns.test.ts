import { expect, test } from "vitest";
import {
  Column,
  PageBreak,
  Path,
  Row,
  type SoneMetadataNode,
  type SoneNode,
  type SoneRenderConfig,
  sone,
  Table,
  TableCell,
  TableRow,
  Text,
} from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

/** A box that stays whole, and `n` lines that are 10 high. */
const box = (height: number) => Column().height(height).bg("red");
const lines = (n: number, from = 1) =>
  Text(Array.from({ length: n }, (_, i) => `l${from + i}`).join("\n"))
    .size(10)
    .lineHeight(1);

const layout = async (node: SoneNode, config?: SoneRenderConfig) =>
  (await sone(node, config).canvasWithMetadata()).metadata;
const boxes = (node: SoneMetadataNode) =>
  (node.children ?? []).map((c) => c.box);
const text = (node: SoneMetadataNode) =>
  (node.paragraphs ?? []).flatMap(([lines]) =>
    lines.map(([segments]) => segments.map(([text]) => text).join("")),
  );

test("columns are about as high as each other", async () => {
  const node = Column(box(40), box(30), box(20), box(50)).columnCount(2);
  const metadata = await layout(node.width(210).columnGap(10));
  expect(metadata.box).toEqual([0, 0, 210, 70]);
  expect(boxes(metadata)).toEqual([
    [0, 0, 100, 40],
    [0, 40, 100, 30],
    [110, 0, 100, 20],
    [110, 20, 100, 50],
  ]);
});

test("text goes on in the next column", async () => {
  const metadata = await layout(Column(lines(7)).columnCount(3).width(300));
  expect(metadata.box[3]).toBe(30);
  expect(boxes(metadata)).toEqual([
    [0, 0, 100, 30],
    [100, 0, 100, 30],
    [200, 0, 100, 10],
  ]);
  expect(metadata.children?.map(text)).toEqual([
    ["l1", "l2", "l3"],
    ["l4", "l5", "l6"],
    ["l7"],
  ]);
});

test("a wrapped line keeps its indent and its place in the paragraph", async () => {
  const words = Text("aa ".repeat(20).trim()).size(10).lineHeight(1);
  const node = Column(words.indent(20).hangingIndent(5)).columnCount(2);
  const { children = [] } = await layout(node.width(200));
  const starts = children.map((part) =>
    part.paragraphs?.[0][0].map(([segments]) => segments[0][1] - part.box[0]),
  );
  expect(starts[0]?.[0]).toBeCloseTo(20);
  expect(new Set(starts.flat().slice(1))).toEqual(new Set([5]));
});

test("columnFill auto fills one column after the other", async () => {
  const node = () => Column(lines(7)).columnCount(3).width(300).height(40);
  expect(boxes(await layout(node().columnFill("auto")))).toEqual([
    [0, 0, 100, 40],
    [100, 0, 100, 30],
  ]);
  expect(boxes(await layout(node()))[0]).toEqual([0, 0, 100, 30]);
  // Without a height there is nothing to fill.
  const free = Column(lines(7)).columnCount(3).columnFill("auto").width(300);
  expect((await layout(free)).box[3]).toBe(70);
});

test("what does not fit goes on in more columns below", async () => {
  const node = Column(lines(10)).columnCount(2).rowGap(5).width(200).height(30);
  expect(boxes(await layout(node))).toEqual([
    [0, 0, 100, 30],
    [100, 0, 100, 30],
    [0, 35, 100, 20],
    [100, 35, 100, 20],
  ]);
});

test("page breaks start a new column", async () => {
  const node = Column(box(10), box(10).pageBreak("before"), box(80));
  const metadata = await layout(node.columnCount(3).width(300));
  expect(boxes(metadata).map(([x, y]) => [x, y])).toEqual([
    [0, 0],
    [100, 0],
    [200, 0],
  ]);
  const three = Column(box(10), PageBreak(), box(20), PageBreak(), box(30));
  const more = await layout(three.columnCount(2).width(200));
  expect(boxes(more).filter(([, , , height]) => height > 0)).toEqual([
    [0, 0, 100, 10],
    [100, 0, 100, 20],
    [0, 20, 100, 30],
  ]);
});

test("pageBreak avoid keeps a child in one column", async () => {
  const node = (avoid: boolean) => {
    const child = lines(6, 5);
    if (avoid) child.pageBreak("avoid");
    return Column(lines(4), child).columnCount(2).width(200);
  };
  expect((await layout(node(false))).box[3]).toBe(50);
  const metadata = await layout(node(true));
  expect(boxes(metadata)).toEqual([
    [0, 0, 100, 40],
    [100, 0, 100, 60],
  ]);
});

test("space between children is left out at the top of a column", async () => {
  const node = Column(box(40), box(40), box(40)).rowGap(20).columnCount(2);
  expect(boxes(await layout(node.width(200)))).toEqual([
    [0, 0, 100, 40],
    [0, 60, 100, 40],
    [100, 0, 100, 40],
  ]);
});

test("columns go from right to left in a right-to-left box", async () => {
  const node = Column(box(20), box(20)).columnCount(2).columnGap(10);
  const metadata = await layout(node.width(210).direction("rtl"));
  expect(boxes(metadata).map(([x]) => x)).toEqual([110, 0]);
});

test("a box with columns is as wide as they need", async () => {
  const node = Column(box(10).width(50), box(10).width(30));
  node.columnCount(3).columnGap(5).padding(2).alignSelf("flex-start");
  const metadata = await layout(Column(node).width(500));
  expect(metadata.children?.[0].box).toEqual([0, 0, 164, 14]);
  const narrow = await layout(Column(node).width(100));
  expect(narrow.children?.[0].box[2]).toBe(100);
});

test("a box that is cut has one background and no border at the cut", async () => {
  const child = Column(lines(8))
    .bg("linear-gradient(to bottom, red, blue)")
    .borderWidth(4)
    .borderColor("lime")
    .padding(6);
  const node = Column(child).columnCount(2).columnGap(20).width(220);
  const metadata = await layout(node);
  expect(metadata.children?.map((part) => part.padding)).toEqual([
    [6, 6, 0, 6],
    [0, 6, 6, 6],
  ]);
  const at = await pixelsOf(sone(node));
  const bottom = metadata.box[3] - 1;
  // The border is at the top of the first part and the bottom of the second.
  expect(at(50, 1)).toEqual([0, 255, 0, 255]);
  expect(at(50, bottom)[1]).toBe(0);
  expect(at(170, 1)[1]).toBe(0);
  expect(at(170, bottom - 1)).toEqual([0, 255, 0, 255]);
  // The gradient goes on where it was.
  const [red, , blue] = at(90, bottom);
  expect(Math.abs(at(210, 0)[0] - red)).toBeLessThan(12);
  expect(Math.abs(at(210, 0)[2] - blue)).toBeLessThan(12);
});

test("a picture higher than a column is cut, not lost", async () => {
  const picture = Path("M0 0H20V100H0Z").fill("red");
  const node = Column(picture).columnCount(2).width(100).height(60);
  expect(boxes(await layout(node))).toEqual([
    [0, 0, 20, 50],
    [50, 0, 20, 50],
  ]);
  const at = await pixelsOf(sone(node));
  expect(at(10, 49)).toEqual([255, 0, 0, 255]);
  expect(at(10, 51)[3]).toBe(0);
  expect(at(60, 49)).toEqual([255, 0, 0, 255]);
});

test("the rows of a table stay whole", async () => {
  const row = (name: string) =>
    TableRow(TableCell(Text(`${name}\n${name}`).size(10).lineHeight(1)));
  const node = Column(Table(row("a"), row("b"), row("c"))).columnCount(2);
  const metadata = await layout(node.width(200));
  expect(metadata.children?.map((table) => table.children?.length)).toEqual([
    2, 1,
  ]);
});

test("columns fill one page before they go on to the next", async () => {
  const mark = (color: string) =>
    Column(Text(color).size(10)).height(60).bg(color).pageBreak("avoid");
  const node = Column(
    Column().height(40),
    Column(...["red", "lime", "blue", "yellow"].map(mark))
      .columnCount(2)
      .width(200),
  );
  const pages = await sone(node, { pageHeight: 100 }).pages();
  expect(pages).toHaveLength(2);
  const colors = pages.map((page, i) => {
    const pixels = page.toBuffer("raw");
    const at = (x: number, y: number) => {
      const start = (y * page.width + x) * 4;
      return [...pixels.subarray(start, start + 3)];
    };
    const y = i === 0 ? 90 : 50;
    return [at(50, y), at(150, y)];
  });
  expect(colors).toEqual([
    [
      [255, 0, 0],
      [0, 255, 0],
    ],
    [
      [0, 0, 255],
      [255, 255, 0],
    ],
  ]);
});

test("the last page of columns is balanced", async () => {
  const node = Column(lines(26)).columnCount(2).width(200);
  const config = { pageHeight: 100, lastPageHeight: "content" } as const;
  const pages = await sone(node, config).pages();
  expect(pages.map((page) => page.height)).toEqual([100, 30]);
});

test("columns inside other boxes work, also next to each other", async () => {
  const article = () => Column(lines(6)).columnCount(2).flex(1);
  const metadata = await layout(Row(article(), article()).width(400));
  expect(metadata.box[3]).toBe(30);
  expect(metadata.children?.map((child) => boxes(child).length)).toEqual([
    2, 2,
  ]);
  const nested = Column(Column(lines(8)).columnCount(2)).columnCount(2);
  expect((await layout(nested.width(400))).box[3]).toBe(20);
});

test("children with a place of their own are not in the columns", async () => {
  const badge = Column().size(10, 10).position("absolute").top(3).right(4);
  const metadata = await layout(
    Column(badge, box(20), box(20)).columnCount(2).width(200),
  );
  expect(metadata.box[3]).toBe(20);
  expect(boxes(metadata)).toContainEqual([186, 3, 10, 10]);
});

test("one column is no columns", async () => {
  const node = () => Column(box(20), lines(3)).gap(5).width(200);
  const [one, plain] = [
    await layout(node().columnCount(1)),
    await layout(node()),
  ];
  expect(boxes(one)).toEqual(boxes(plain));
});

test("a number of columns that makes no sense is an error", () => {
  for (const count of [0, -1, 1.5, Number.NaN, 5000]) {
    expect(() => Column().columnCount(count)).toThrow("columnCount");
  }
});
