import { expect, test } from "vitest";
import {
  Span,
  sone,
  Text,
  TextDefault,
  type TextNode,
} from "../../src/index.ts";
import { renderExpanded } from "../fixtures/metadata.ts";

const LONG = "The quick brown fox jumps over the lazy dog again and again";
const KHMER = "ភាសាខ្មែរមានអក្សរស្អាត";

async function render(node: TextNode) {
  const { metadata } = await renderExpanded(node);
  const { size, textScale, blocks = [] } = metadata.props;
  const lines = blocks.flatMap(({ paragraph }) => paragraph.lines);
  const segments = lines.map((line) => line.segments);
  return {
    size,
    textScale,
    // Unlike the box, not rounded up to whole pixels.
    width: Math.max(...lines.map((line) => line.width)),
    texts: segments.map((line) => line.map((s) => s.text).join("")),
    widths: segments.flat().map((s) => s.width),
  };
}

const mono = (text: string) => Text(text).font("GeistMono").size(20);
const khmer = () => Text(KHMER).font("NotoSansKhmer").size(20);

test("text scale changes the width of the letters", async () => {
  for (const text of [() => mono("Hello"), khmer]) {
    const { width } = await render(text());
    for (const scale of [0.5, 0.8, 1.5]) {
      const scaled = await render(text().textScale(scale));
      expect(scaled.width).toBeCloseTo(width * scale, 0);
    }
  }
});

test("text scale leaves the height and the spacing alone", async () => {
  const plain = await renderExpanded(mono("Hello"));
  const scaled = await renderExpanded(mono("Hello").textScale(0.5));
  expect(scaled.metadata.height).toBe(plain.metadata.height);

  const { width } = await render(mono("Hello").textScale(0.5));
  const spaced = await render(mono("Hello").textScale(0.5).letterSpacing(4));
  expect(spaced.width - width).toBeCloseTo(5 * 4, 1);
});

test("narrower text wraps later", async () => {
  const plain = await render(mono(LONG).width(300));
  const scaled = await render(mono(LONG).width(300).textScale(0.6));
  expect(scaled.texts.length).toBeLessThan(plain.texts.length);
});

test("a span can have its own text scale", async () => {
  const text = Text("aaaa", Span("bbbb").textScale(0.5), Span("cccc"));
  const { widths } = await render(text.font("GeistMono").size(20));
  expect(widths[1]).toBeCloseTo(widths[0] / 2, 1);
  expect(widths[2]).toBeCloseTo(widths[0], 1);
});

/** The columns of a drawing between which there is ink. */
async function ink(node: TextNode): Promise<[number, number]> {
  const image = sone(node.width(300).height(40));
  const { width } = await image.canvas();
  const pixels = await image.raw();
  const used: number[] = [];
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] > 60) used.push(((i - 3) / 4) % width);
  }
  const scale = 300 / width;
  return [
    used.reduce((a, b) => Math.min(a, b)) * scale,
    used.reduce((a, b) => Math.max(a, b)) * scale,
  ];
}

test("text is drawn as wide as it is measured, in any paint", async () => {
  const text = () => mono("HHHHHHHHHH").textScale(0.5);
  const [left, right] = await ink(text());
  expect(right).toBeGreaterThan(50);
  expect(right).toBeLessThan(60);

  // Gradients and outlines are drawn another way.
  const gradient = "linear-gradient(90deg, red, blue)";
  const other = await ink(text().color(gradient));
  expect(Math.abs(other[0] - left)).toBeLessThan(1.1);
  expect(Math.abs(other[1] - right)).toBeLessThan(1.1);
});

test("letter spacing in em follows the font size", async () => {
  const em = await render(mono("Hello").letterSpacing("0.1em"));
  const px = await render(mono("Hello").letterSpacing(2));
  expect(em.width).toBe(px.width);

  const fitted = (spacing: `${number}em` | number) =>
    render(
      mono("Hello")
        .letterSpacing(spacing)
        .textWrap("nowrap")
        .width(300)
        .autofit(),
    );
  const { size } = await fitted("0.1em");
  expect(size).toBeGreaterThan(40);
  const same = await render(
    mono("Hello")
      .size(size)
      .letterSpacing(size * 0.1),
  );
  expect((await fitted("0.1em")).width).toBeCloseTo(same.width, 1);
});

test("font variations set the axes of a variable font", async () => {
  const { width } = await render(khmer());
  const narrow = await render(khmer().fontVariation("wdth", 62.5));
  expect(narrow.width).toBeLessThan(width * 0.95);

  // Fonts without the axis are unaffected.
  const fixed = await render(mono("Hello").fontVariation("wdth", 62.5));
  expect(fixed.width).toBe((await render(mono("Hello"))).width);
});

test("the weight axis wins over the weight", async () => {
  const bold = await render(khmer().weight(900));
  const axis = await render(khmer().fontVariation("wght", 900));
  expect(axis.width).toBe(bold.width);
});

test("font variations add up through defaults, text and spans", async () => {
  const text = Text(Span(KHMER).fontVariation("wght", 900)).size(20);
  const { metadata } = await renderExpanded(
    TextDefault(text.font("NotoSansKhmer")).fontVariation("wdth", 62.5),
  );
  const { blocks = [] } = metadata.props;
  const both = khmer().fontVariation("wdth", 62.5).fontVariation("wght", 900);
  expect(blocks[0].paragraph.lines[0].width).toBe((await render(both)).width);
});

test("a font variation axis has four letters", () => {
  expect(() => Text("x").fontVariation("width", 80)).toThrow(/four-letter/);
});

const fitted = (text: string, width: number) =>
  mono(text).textWrap("nowrap").width(width).autofit().minTextScale(0.8);

test("autofit condenses text before it shrinks it", async () => {
  // 10 characters of 12 pixels.
  const { width } = await render(mono("0123456789"));
  expect(width).toBeCloseTo(120, 0);

  const condensed = await render(fitted("0123456789", 108));
  expect(condensed.size).toBe(20);
  expect(condensed.textScale).toBeGreaterThan(0.89);
  expect(condensed.textScale).toBeLessThanOrEqual(0.9);
  expect(condensed.width).toBeLessThanOrEqual(108.01);

  const both = await render(fitted("0123456789", 60));
  const plain = await render(
    mono("0123456789").textWrap("nowrap").width(60).autofit(),
  );
  expect(both.size).toBeLessThan(20);
  expect(both.size).toBeGreaterThan(plain.size);
  expect(both.textScale).toBeGreaterThanOrEqual(0.8);
  expect(both.width).toBeLessThanOrEqual(60.01);
});

test("text that has room is not condensed", async () => {
  const { size, textScale } = await render(fitted("Hi", 200));
  expect(textScale).toBe(1);
  expect(size).toBeGreaterThan(100);
});

test("autofit condenses wrapped text too", async () => {
  const box = (text: TextNode) => text.width(300).height(60).autofit();
  const plain = await render(box(mono(LONG)));
  const condensed = await render(box(mono(LONG)).minTextScale(0.7));
  expect(condensed.size).toBeGreaterThan(plain.size);
  expect(condensed.textScale).toBeLessThan(1);
});

test("text is cut at the minimum scale and size", async () => {
  const text = fitted(LONG, 200).minSize(18).textOverflow("ellipsis");
  const { size, textScale, texts } = await render(text);
  expect(size).toBe(18);
  expect(textScale).toBeCloseTo(0.8, 5);
  expect(texts[0]).toMatch(/…$/);
});

test("autofit condenses spans by the same amount", async () => {
  const text = Text("01234", Span("56789").color("red"))
    .font("GeistMono")
    .size(20);
  const { widths } = await render(
    text.textWrap("nowrap").width(108).autofit().minTextScale(0.8),
  );
  expect(widths[0] + widths[1]).toBeLessThanOrEqual(108.01);
  expect(widths[1]).toBeCloseTo(widths[0], 1);
});
