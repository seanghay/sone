import { describe, expect, test } from "vitest";
import {
  Column,
  type LengthPercentage,
  Span,
  sone,
  Text,
  type TextNode,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";
import { inkOf } from "../fixtures/pixels.ts";

const box = (text: TextNode, at: LengthPercentage = 60) =>
  Column(text.position("absolute").left(5).baseline(at)).size(200, 100);
const place = (...given: Parameters<typeof box>) => sone(box(...given));

describe("baseline", () => {
  test("puts the letters on a line, whatever the font", async () => {
    for (const text of [
      Text("H").font("GeistMono").size(10),
      Text("H").font("GeistMono").size(50),
      Text("H").font("GoogleSans").size(30),
      Text("H").font("GeistMono").size(20).lineHeight(3),
      Text("H").font("GeistMono").size(20).lineHeight("9px"),
      Text("H").font("GeistMono").size(20).padding(7).borderWidth(2),
      Text("H", Span("H").size(30)).font("GeistMono").size(12),
      Text("H").font("GeistMono").size(20).autofit().width(9).height(20),
    ]) {
      const { bottom } = await inkOf(place(text.borderColor("white")));
      expect(bottom).toBeCloseTo(60, 0);
      expect(Math.abs(bottom - 60)).toBeLessThanOrEqual(0.25);
    }
  });

  test("takes fractions and lengths", async () => {
    const text = () => Text("H").font("GeistMono").size(20);
    for (const [at, y] of [
      [60.5, 60.5],
      [60.75, 60.75],
      ["30pt", 40],
      ["50%", 50],
      ["3em", 60],
      [0, 0],
    ] as const) {
      if (y === 0) continue;
      const { bottom } = await inkOf(place(text(), at));
      expect(Math.abs(bottom - y)).toBeLessThanOrEqual(0.25);
    }
  });

  test("is where metadata says", async () => {
    const text = Text("H").font("GeistMono").size(20).left(5).padding(3);
    const { children } = await metadataOf(box(text, 42.5));
    const [node] = children ?? [];
    const [[lines]] = node.paragraphs ?? [];
    const [segments, , , baseline] = lines[0];
    // The first segment begins at the top of its own letters.
    expect(segments[0][2] + segments[0][5]).toBeCloseTo(42.5, 2);
    expect(node.box[1] + 3 + baseline).toBeCloseTo(42.5, 2);
  });

  test("the first line counts, and the sides work as usual", async () => {
    const text = Text("H\nH").font("GeistMono").size(20).lineHeight(1.5);
    const node = text.position("absolute").right(10).baseline(40);
    const ink = await inkOf(sone(Column(node).size(200, 100)));
    expect(ink.bottom).toBeCloseTo(70, 0);
    expect(ink.right).toBeLessThanOrEqual(190);
    expect(ink.right).toBeGreaterThan(186);
  });

  test("says what it needs", async () => {
    const text = () => Text("H").font("GeistMono").baseline(10);
    const fails = (node: TextNode, message: string) =>
      expect(sone(Column(node)).png()).rejects.toThrow(message);
    await fails(text(), '.baseline() needs .position("absolute").');
    const absolute = () => text().position("absolute");
    await fails(absolute().top(5), "leave out .top() and .bottom()");
    await fails(absolute().bottom(5), "leave out .top() and .bottom()");
    await fails(absolute().orientation(90), "horizontal lines");
    await fails(absolute().writingMode("vertical-rl"), "horizontal lines");
  });
});
