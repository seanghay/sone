import { afterEach, describe, expect, test, vi } from "vitest";
import {
  Column,
  Path,
  Photo,
  Row,
  Span,
  sone,
  Text,
  type TextNode,
} from "../../src/index.ts";
import { type Metadata, renderExpanded } from "../fixtures/metadata.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = [255, 0, 0, 255];
const box = (width = 30, height = 10) => Column().size(width, height).bg("red");

const layout = async (
  text: TextNode,
  width?: number,
): Promise<{ node: Metadata; lines: string[]; heights: number[] }> => {
  text.font("GeistMono");
  if (text.props.size == null) text.size(20);
  const root = Column(text);
  if (width != null) root.width(width);
  const { canvas, metadata } = await renderExpanded(root);
  canvas.delete();
  const node = metadata.children[0];
  const lines = node.props.blocks?.flatMap((b) => b.paragraph.lines) ?? [];
  return {
    node,
    lines: lines.map((line) => line.segments.map((s) => s.text).join("")),
    heights: lines.map((line) => line.height),
  };
};

/** The top of a box among text, and the text's baseline. */
const placed = async (text: TextNode) => {
  const { node } = await layout(text);
  const line = node.props.blocks?.[0].paragraph.lines[0];
  const letter = line?.segments.find((s) => s.text.trim() === "x");
  if (letter == null) throw new Error("Expected a letter");
  return {
    box: node.children[0],
    baseline: letter.run.y + letter.ascent,
    height: line?.height ?? 0,
  };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("boxes in text", () => {
  test("take their place between the letters", async () => {
    // Letters of this font are all 12 wide at this size.
    const { node, lines } = await layout(Text("ab", box(), "cd"));
    expect(lines).toEqual(["ab\ufffccd"]);
    expect(node.children).toHaveLength(1);
    expect(node.children[0]).toMatchObject({ x: 24, width: 30, height: 10 });
    expect(node.width).toBe(78);
  });

  test("are drawn there", async () => {
    const at = await pixelsOf(
      sone(Text("ab", box(), "cd").font("GeistMono").size(20)),
    );
    const { node } = await layout(Text("ab", box(), "cd"));
    const { x, y } = node.children[0];
    expect(at(x, y)).toEqual(RED);
    expect(at(x + 29, y + 9)).toEqual(RED);
    expect(at(x - 1, y)).not.toEqual(RED);
    expect(at(x + 30, y)).not.toEqual(RED);
  });

  test("can be photos, paths and layouts", async () => {
    const png = await sone(box(4, 4)).png();
    const { node } = await layout(
      Text(
        Photo(png).size(8),
        Path("M0 0H10V10Z").size(10),
        Row(box(5, 5), Text("ab")).gap(5),
      ),
    );
    expect(node.children.map((c) => [c.type, c.x, c.width])).toEqual([
      ["photo", 0, 8],
      ["path", 8, 10],
      ["row", 18, 34],
    ]);
  });

  test("text in them takes the style of the text around", async () => {
    const { node } = await layout(
      Text("a", Column(Text("b")))
        .color("red")
        .underline()
        .size(30),
    );
    const { props } = node.children[0].children[0];
    expect(props).toMatchObject({
      size: 30,
      color: "red",
      font: ["GeistMono"],
    });
    expect(props.underline).toBe(0);
  });
});

describe("verticalAlign", () => {
  test("baseline is the bottom of a box without text", async () => {
    const { box: at, baseline } = await placed(Text("x", box()));
    expect(at.y + at.height).toBeCloseTo(baseline, -0.5);
  });

  test("baseline is that of the first line of text in a box", async () => {
    const pill = Row(Text("a\nb").size(10)).padding(6);
    const { node } = await layout(Text("x", pill));
    const [outer] = node.props.blocks ?? [];
    const inner = node.children[0].children[0].props.blocks?.[0];
    const line = (block: typeof outer | undefined) => {
      const [segment] = block?.paragraph.lines[0].segments ?? [];
      return segment.run.y + segment.ascent;
    };
    expect(Math.abs(line(outer) - line(inner))).toBeLessThan(1);
  });

  test("top and bottom are the edges of the line", async () => {
    const tall = () => box(10, 80);
    const top = await placed(Text("x", box().verticalAlign("top"), tall()));
    expect(top.box.y).toBe(0);
    const bottom = await placed(
      Text("x", box().verticalAlign("bottom"), tall()),
    );
    expect(bottom.box.y + 10).toBeCloseTo(bottom.height, -0.5);
  });

  test("middle is halfway up a small letter", async () => {
    const { box: at, baseline } = await placed(
      Text("x", box(10, 40).verticalAlign("middle")),
    );
    const middle = baseline - (at.y + 20);
    expect(middle).toBeGreaterThan(3);
    expect(middle).toBeLessThan(8);
  });

  test("tall boxes make the line higher, at any alignment", async () => {
    for (const align of ["baseline", "middle", "top", "bottom"] as const) {
      const { height } = await placed(
        Text("x", box(10, 100).verticalAlign(align)),
      );
      expect(height).toBeGreaterThanOrEqual(100);
      expect(height).toBeLessThan(110);
    }
  });

  test("margins count", async () => {
    const plain = await placed(Text("x", box()));
    const raised = await placed(Text("x", box().marginBottom(4)));
    expect(plain.box.y - raised.box.y).toBe(4);
    const spaced = await placed(Text("x", box().marginLeft(7)));
    expect(spaced.box.x - plain.box.x).toBe(7);
  });

  test("a wrong value is an error", async () => {
    await expect(
      layout(Text("x", box().verticalAlign("center" as "middle"))),
    ).rejects.toThrow('Invalid verticalAlign "center"');
  });
});

describe("boxes and lines", () => {
  test("a box moves to the next line if it does not fit", async () => {
    const { lines, node } = await layout(Text("abcd ", box(30), " ef"), 72);
    expect(lines).toEqual(["abcd", "\ufffc ef"]);
    expect(node.children[0].x).toBe(0);
  });

  test("text in a box wraps at the width there is", async () => {
    const { node } = await layout(Text("a ", Column(Text("bb bb bb bb"))), 72);
    expect(node.children[0].width).toBeLessThanOrEqual(72);
    expect(node.children[0].children[0].height).toBeGreaterThan(40);
  });

  test("a percentage is of the text's width", async () => {
    const { node } = await layout(
      Text("a ", Column().width("50%").height(5)),
      200,
    );
    expect(node.children[0].width).toBe(100);
  });

  test("justified lines reach the edge", async () => {
    const { node } = await layout(
      Text("ab ", box(12), " ab ab ab ab ab").align("justify"),
      118,
    );
    const [line] = node.props.blocks?.[0].paragraph.lines ?? [];
    const last = line.segments[line.segments.length - 1];
    expect(last.run.x + last.run.width).toBeCloseTo(118, 0);
    expect(node.children[0].x).toBeGreaterThan(36);
  });

  test("an ellipsis takes a box away as a whole", async () => {
    const long = () =>
      Text("abc ", box(24), "defghi")
        .textWrap("nowrap")
        .textOverflow("ellipsis");
    const wide = await layout(long(), 110);
    expect(wide.lines).toEqual(["abc \ufffcde…"]);
    expect(wide.node.children).toHaveLength(1);
    const narrow = await layout(long(), 74);
    expect(narrow.lines).toEqual(["abc…"]);
    expect(narrow.node.children).toHaveLength(0);
  });

  test("balance counts them", async () => {
    const { lines } = await layout(
      Text("aa ", box(24), " aa aa aa aa").textWrap("balance"),
      180,
    );
    expect(lines).toEqual(["aa \ufffc aa", "aa aa aa"]);
  });

  test("autofit keeps their size", async () => {
    const text = Text("abc ", box(40, 10), " def").textWrap("nowrap").autofit();
    const { node } = await layout(text.width(120).height(60), 120);
    expect(node.children[0]).toMatchObject({ width: 40, height: 10 });
    const [{ paragraph }] = node.props.blocks ?? [];
    expect(paragraph.lines[0].width).toBeLessThanOrEqual(120);
    expect(paragraph.lines[0].width).toBeGreaterThan(100);
  });

  test("right-to-left text goes on at their left", async () => {
    const text = Text("אבג ", box(30), " דהו").size(20);
    const { canvas, metadata } = await renderExpanded(
      Column(text.font("NotoSansHebrew").direction("rtl")).width(200),
    );
    canvas.delete();
    const [node] = metadata.children;
    const [first, inline, second] =
      node.props.blocks?.[0].paragraph.lines[0].segments ?? [];
    expect(first.run.x).toBeGreaterThan(inline.run.x);
    expect(inline.run.x).toBeGreaterThan(second.run.x);
    expect(node.children[0].x).toBeCloseTo(inline.run.x, -0.5);
  });

  test("pages do not cut them", async () => {
    const line = () => Text("x ", box(20, 40)).font("GeistMono").size(20);
    const text = Text(
      ...Array.from({ length: 6 }, () => ["x ", box(20, 40), "\n"]).flat(),
    );
    const { canvas, metadata } = await renderExpanded(line());
    canvas.delete();
    const pages = await sone(Column(text.font("GeistMono").size(20)), {
      pageHeight: metadata.height * 2.5 + 10,
      margin: 5,
    }).pages();
    const { width, height } = pages[0];
    let red = 0;
    for (const page of pages) {
      const pixels = page.toBuffer("raw");
      const rows = new Set<number>();
      for (let i = 0; i < width * height; i++) {
        if (pixels[i * 4] > 250 && pixels[i * 4 + 1] < 5) {
          rows.add(Math.floor(i / width));
        }
      }
      expect(rows.size % 40).toBe(0);
      red += rows.size;
      page.delete();
    }
    expect(red).toBe(240);
    expect(pages.length).toBeGreaterThan(2);
  });

  test("turned text turns them as well", async () => {
    const { node } = await layout(Text("ab", box(30, 10)).orientation(90));
    expect(node.children[0]).toMatchObject({ width: 30, height: 10 });
    expect(node.height).toBe(54);
  });
});

test("boxes among text have fonts, photos and callbacks of their own", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const text = Text("a ", Row(Text("b").font("Nowhere")), Span(" c"));
  await sone(text.font("GeistMono")).png();
  expect(warn.mock.calls.flat().join(" ")).toContain("Nowhere");
});
