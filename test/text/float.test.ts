import { describe, expect, test } from "vitest";
import {
  Column,
  Row,
  type SoneNode,
  sone,
  Text,
  type TextNode,
} from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

/** Letters are 12 wide and lines 20 high. */
const text = (...children: Parameters<typeof Text>) =>
  Text(...children)
    .font("GeistMono")
    .size(20)
    .lineHeight(1);
const box = (width: number, height: number, side: "left" | "right" = "left") =>
  Column().size(width, height).bg("red").float(side);

/** The lines of a text with where they begin, and where the boxes are. */
const layout = async (node: TextNode, width?: number) => {
  const root = Column(node);
  if (width != null) root.width(width);
  const { metadata } = await sone(root).canvasWithMetadata();
  const text = metadata.children?.[0];
  const lines = (text?.paragraphs ?? []).flatMap(([lines]) =>
    lines
      .filter(([segments]) => segments.length > 0)
      .map(([segments]): [string, number] => [
        segments.map(([text]) => text).join(""),
        Math.round(segments[0][1]),
      ]),
  );
  return {
    lines,
    boxes: (text?.children ?? []).map((child) => child.box),
    size: text?.box.slice(2),
  };
};

describe("floats", () => {
  test("text flows around a box on the left", async () => {
    const node = text(box(36, 40), "aa bb cc dd ee ff gg");
    expect(await layout(node, 120)).toEqual({
      lines: [
        ["aa bb", 36],
        ["cc dd", 36],
        ["ee ff gg", 0],
      ],
      boxes: [[0, 0, 36, 40]],
      size: [120, 60],
    });
  });

  test("text flows around a box on the right", async () => {
    const node = text(box(36, 40, "right"), "aa bb cc dd ee ff gg");
    expect(await layout(node, 120)).toMatchObject({
      lines: [
        ["aa bb", 0],
        ["cc dd", 0],
        ["ee ff gg", 0],
      ],
      boxes: [[84, 0, 36, 40]],
    });
  });

  test("a margin keeps the text away", async () => {
    const node = text(box(20, 20).margin(4, 16, 10, 0), "aa bb cc dd");
    expect(await layout(node, 120)).toMatchObject({
      lines: [
        ["aa bb", 36],
        ["cc dd", 36],
      ],
      boxes: [[0, 4, 20, 20]],
    });
  });

  test("a box starts at the line it is in, or below it", async () => {
    const node = (width: number) =>
      text("aa bb cc ", box(width, 20), "dd ee ff");
    expect(await layout(node(12), 120)).toMatchObject({
      lines: [
        ["aa bb cc", 12],
        ["dd ee ff", 0],
      ],
      boxes: [[0, 0, 12, 20]],
    });
    expect(await layout(node(60), 120)).toMatchObject({
      lines: [
        ["aa bb cc", 0],
        ["dd ee", 60],
        ["ff", 0],
      ],
      boxes: [[0, 20, 60, 20]],
    });
  });

  test("boxes are next to each other, or below if they do not fit", async () => {
    const node = text(box(30, 30), box(30, 10), box(80, 10), "aa");
    expect((await layout(node, 120)).boxes).toEqual([
      [0, 0, 30, 30],
      [30, 0, 30, 10],
      [30, 10, 80, 10],
    ]);
  });

  test("words go below a box that leaves no room for them", async () => {
    const node = text(box(100, 30), "abcdef");
    expect(await layout(node, 120)).toMatchObject({
      lines: [["abcdef", 0]],
      size: [120, 50],
    });
  });

  test("the text is as high as its boxes", async () => {
    expect((await layout(text(box(30, 90), "aa"), 120)).size).toEqual([
      120, 90,
    ]);
    expect((await layout(text(box(30, 90)), 120)).size).toEqual([120, 90]);
  });

  test("paragraphs go on next to a box", async () => {
    const node = text(box(36, 70), "aa\nbb\ncc\ndd").paragraphSpacing(10);
    expect((await layout(node, 120)).lines).toEqual([
      ["aa", 36],
      ["bb", 36],
      ["cc", 36],
      ["dd", 0],
    ]);
  });

  test("lines are aligned in the room that is left", async () => {
    const node = () => text(box(36, 20), "aa bbb cc ddd ee");
    expect((await layout(node().align("right"), 132)).lines).toEqual([
      ["aa bbb", 60],
      ["cc ddd ee", 24],
    ]);
    expect((await layout(node().align("center"), 132)).lines).toEqual([
      ["aa bbb", 48],
      ["cc ddd ee", 12],
    ]);
    const { metadata } = await sone(
      Column(text(box(36, 20), "aa bb cc dd ee").align("justify")).width(120),
    ).canvasWithMetadata();
    const [segments] = metadata.children?.[0].paragraphs?.[0][0][0] ?? [[]];
    const last = segments[segments.length - 1];
    expect(last[1] + last[3]).toBeCloseTo(120, 0);
  });

  test("a word that does not fit keeps other lines off the box", async () => {
    const node = text(box(24, 20, "right"), "a bb abcdefghijklmnop cc");
    expect((await layout(node.align("right"), 96)).lines).toEqual([
      ["a bb", 24],
      ["abcdefgh", 0],
      ["ijklmnop", 0],
      ["cc", 72],
    ]);
  });

  test("a line that is too long begins next to the box", async () => {
    const node = () => text(box(24, 20), "abcdefghij").textWrap("nowrap");
    for (const align of ["left", "center", "right"] as const) {
      const { lines } = await layout(node().align(align), 96);
      expect(lines).toEqual([["abcdefghij", 24]]);
    }
  });

  test("the natural width has room for the boxes", async () => {
    const node = Row(text(box(30, 10), box(20, 10, "right"), "aa bb"));
    const { metadata } = await sone(Row(node)).canvasWithMetadata();
    expect(metadata.box[2]).toBe(110);
  });

  test("lines that are left out take their boxes with them", async () => {
    const node = text("aa bb cc dd ee ff ", box(30, 90), "gg").maxLines(2);
    expect(await layout(node, 72)).toMatchObject({
      lines: [
        ["aa bb", 0],
        ["cc dd", 0],
      ],
      boxes: [],
      size: [72, 40],
    });
  });

  test("an ellipsis leaves room for a box", async () => {
    const node = text(box(36, 40), "aa bb cc dd ee ff")
      .maxLines(2)
      .textOverflow("ellipsis");
    const { lines } = await layout(node, 120);
    expect(lines[1][0]).toMatch(/…$/);
    expect(lines[1][0].length * 12).toBeLessThanOrEqual(84);
  });

  test("boxes are drawn where they are", async () => {
    const root = Column(text(box(30, 30, "right"), "aa")).size(100, 40);
    const pixel = await pixelsOf(sone(root.bg("white")));
    expect(pixel(85, 15)).toEqual([255, 0, 0, 255]);
    expect(pixel(60, 15)).toEqual([255, 255, 255, 255]);
    expect(pixel(85, 35)).toEqual([255, 255, 255, 255]);
  });

  test("none is a box in the line", async () => {
    const node = text("aa", box(12, 10).float("none"), "bb");
    expect((await layout(node)).lines).toEqual([["aa\ufffcbb", 0]]);
  });

  test("pages and columns end above a box, not in it", async () => {
    const node = () => text("a\nb\n", box(30, 50), "c d e f g h");
    const page = Column(node()).width(60).bg("white");
    const pages = await sone(page, { pageHeight: 80 }).pages();
    const reds = pages.map((page) => {
      const pixels = page.toBuffer("raw");
      return [10, 45].map((y) => pixels[(y * 60 + 25) * 4 + 1] === 0);
    });
    expect(reds).toEqual([
      [false, false],
      [true, true],
    ]);

    const root = Column(node()).columnCount(2).height(80).width(120);
    const { metadata } = await sone(root).canvasWithMetadata();
    const boxes = metadata.children?.flatMap((c) => c.children ?? []) ?? [];
    expect(boxes.map((b) => b.box)).toEqual([[60, 0, 30, 50]]);
  });

  test("a box anywhere else, or on another side, is an error", async () => {
    const drawn = (node: SoneNode) => sone(node).png();
    await expect(drawn(Column(box(10, 10)))).rejects.toThrow(
      "float() is for boxes in a Text",
    );
    await expect(
      // @ts-expect-error not a side
      drawn(Text(Column().size(10).float("center"))),
    ).rejects.toThrow('Invalid float "center"');
  });
});
