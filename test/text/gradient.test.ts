import { describe, expect, test } from "vitest";
import { Column, Span, sone, Text, type TextNode } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

/** Letters are 12 wide and lines 20 high. */
const text = (...children: Parameters<typeof Text>) =>
  Text(...children)
    .font("GeistMono")
    .size(20)
    .lineHeight(1);
const across = "linear-gradient(90deg, #f00, #00f)";
const down = "linear-gradient(180deg, #f00, #00f)";

/** How red the letters in a part are, from 0 for blue to 1. */
const redness = async (node: TextNode, width = 240) => {
  const pixel = await pixelsOf(sone(Column(node).width(width).bg("white")));
  return (left: number, top: number, right: number, bottom: number) => {
    let [red, count] = [0, 0];
    for (let y = top; y < bottom; y++) {
      for (let x = left; x < right; x++) {
        const [r, g, b] = pixel(x, y);
        // Only what a letter covers, or nearly.
        if (g > 60) continue;
        red += Math.max(r - g, 0) / (r + b - 2 * g || 1);
        count++;
      }
    }
    expect(count).toBeGreaterThan(5);
    return red / count;
  };
};
/** The same for every letter in a line. */
const letters = async (node: TextNode, count: number, first = 0) => {
  const red = await redness(node);
  return Array.from({ length: count }, (_, i) =>
    red((first + i) * 12, 0, (first + i + 1) * 12, 20),
  );
};

describe("gradients in text", () => {
  test("begin and end with the span", async () => {
    const node = text("aaaaa ", Span("MMMMM").color(across), " aaa");
    const reds = await letters(node, 5, 6);
    expect(reds[0]).toBeGreaterThan(0.85);
    expect(reds[2]).toBeCloseTo(0.5, 1);
    expect(reds[4]).toBeLessThan(0.15);
  });

  test("begin and end with every line", async () => {
    const red = await redness(text("MMM\nMMM\nMMM").color(down));
    for (const top of [0, 20, 40]) {
      const [upper, lower] = [
        red(0, top, 36, top + 8),
        red(0, top + 12, 36, top + 20),
      ];
      expect(upper).toBeGreaterThan(0.6);
      expect(lower).toBeLessThan(0.4);
    }
    const wrapped = await redness(text("MMM MM").color(across).width(40));
    expect(wrapped(0, 20, 12, 40)).toBeGreaterThan(0.7);
    expect(wrapped(12, 20, 24, 40)).toBeLessThan(0.3);
  });

  test("go on through spans that share them", async () => {
    for (const color of [across, across.replace("#f00", "rgb(255 0 none)")]) {
      const node = text("MM", Span("MM").weight("bold"), "MM").color(color);
      const reds = await letters(node, 6);
      for (const [index, red] of reds.entries()) {
        expect(red).toBeCloseTo(1 - (index + 0.5) / 6, 1);
      }
    }
  });

  test("start again after text with another color", async () => {
    const span = () => Span("MM").color(across);
    const reds = await letters(text(span(), "M", span()).color("red"), 5);
    expect(Math.min(reds[0], reds[3])).toBeGreaterThan(0.65);
    expect(Math.max(reds[1], reds[4])).toBeLessThan(0.35);
  });

  test("reach both ends of justified lines", async () => {
    const node = text("M M MMMMMMMM").color(across).align("justify").width(100);
    const red = await redness(node, 100);
    expect(red(0, 0, 12, 20)).toBeGreaterThan(0.85);
    expect(red(88, 0, 100, 20)).toBeLessThan(0.15);
  });

  test("follow the text when that is aligned or turned", async () => {
    const node = text("MMMM").color(across).align("right").width(240);
    const reds = await letters(node, 4, 16);
    expect(reds[0]).toBeGreaterThan(0.8);
    expect(reds[3]).toBeLessThan(0.2);

    // From top to bottom, as the text runs.
    const turned = await redness(
      text("a", Span("MMMM").color(across)).orientation(90),
      20,
    );
    expect(turned(0, 12, 20, 24)).toBeGreaterThan(0.8);
    expect(turned(0, 48, 20, 60)).toBeLessThan(0.2);
  });
});
