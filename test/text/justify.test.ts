import { describe, expect, test } from "vitest";
import {
  Column,
  type SoneMetadataLine,
  Span,
  sone,
  Text,
  TextDefault,
  type TextJustify,
  type TextNode,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";
import { inkOf } from "../fixtures/pixels.ts";

const KHMER =
  "ព្រះរាជាណាចក្រកម្ពុជាជាប្រទេសមួយស្ថិតនៅអាស៊ីអាគ្នេយ៍មានព្រំប្រទល់ជាប់នឹងប្រទេសថៃឡាវនិងវៀតណាម";
const LATIN = "The quick brown fox jumps over the lazy dog and runs away";

const khmer = (...text: Parameters<typeof Text>) =>
  Text(...text)
    .font("NotoSansKhmer")
    .size(16)
    .align("justify");
const spread = (...text: Parameters<typeof Text>) =>
  khmer(...text).textJustify("inter-character");
const latin = (text = LATIN) =>
  Text(text).font("GeistMono").size(10).align("justify");

const linesOf = async (text: TextNode, width = 300) => {
  const { paragraphs = [] } = await metadataOf(text.width(width));
  return paragraphs.flatMap(([lines]) => lines);
};
/** What is widened: `[spaces, gaps]` of each line. */
const widened = (lines: SoneMetadataLine[]) =>
  lines.map(([, , , , spaces = 0, gaps = 0]) => [spaces, gaps]);
const right = ([segments]: SoneMetadataLine) => {
  const [, x, , width] = segments[segments.length - 1];
  return x + width;
};

describe("justified text", () => {
  test("lines without spaces stay as they are", async () => {
    const lines = await linesOf(khmer(KHMER));
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) {
      expect(line).toHaveLength(4);
      expect(right(line)).toBeCloseTo(line[1], 1);
    }
  });

  test("inter-character widens them between their letters", async () => {
    const lines = await linesOf(spread(KHMER));
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines.slice(0, -1)) {
      expect(line[1]).toBeLessThan(300);
      expect(right(line)).toBeCloseTo(300, 1);
      expect(line[4]).toBe(0);
      expect(line[5]).toBeGreaterThan(10);
    }
    const last = lines[lines.length - 1];
    expect(right(last)).toBeCloseTo(last[1], 1);
    expect(last).toHaveLength(4);
  });

  test("the letters are drawn there", async () => {
    const text = "អាគ្នេយ៍មានព្រំប្រទល់ជាប់នឹងប្រទេសថៃឡាវនិងវៀតណាម";
    const line = (justify: TextJustify) =>
      khmer(text).textJustify(justify).width(300);
    const wide = await inkOf(sone(line("inter-character")));
    const plain = await inkOf(sone(line("inter-word")));
    expect(wide.left).toBeCloseTo(plain.left, 1);
    expect(wide.right).toBeGreaterThan(plain.right + 5);
    expect(wide.right).toBeGreaterThan(297);
    expect(wide.right).toBeLessThanOrEqual(300.5);
  });

  test("a syllable with its marks is one letter", async () => {
    // អា គ្នេ យ៍ មា ន ព្រំ ប្រ ទ ល់ ជា ប់ នឹ ង ប្រ ទេ ស ថៃ ឡា វ
    const text = "អាគ្នេយ៍មានព្រំប្រទល់ជាប់នឹងប្រទេសថៃឡាវ";
    const lines = await linesOf(spread(`${text}និងវៀតណាម`).size(40), 760);
    expect(lines[0][0].map(([text]) => text).join("")).toBe(text);
    expect(lines[0][5]).toBe(18);
  });

  test("it does not matter how the text is put together", async () => {
    const [a, b] = ["ព្រះរាជាណាចក្រ", "កម្ពុជាជាប្រទេសមួយស្ថិត"];
    const c = KHMER.slice(a.length + b.length);
    expect(KHMER).toBe(a + b + c);
    const whole = await linesOf(spread(KHMER));
    for (const parts of [
      [a, b, c],
      [a, Span(b).color("red"), c],
      [Span(a).underline(1), b, Span(c).weight(700)],
    ]) {
      const lines = await linesOf(spread(...parts));
      expect(widened(lines)[0]).toEqual(widened(whole)[0]);
      expect(right(lines[0])).toBeCloseTo(300, 1);
      // Each piece starts where the one before it ends.
      for (const [segments] of lines) {
        for (const [index, [, x]] of segments.slice(1).entries()) {
          const [, before, , width] = segments[index];
          expect(x).toBeCloseTo(before + width, 1);
        }
      }
    }
  });

  test("spaces are widened where there are some", async () => {
    const text = "ប្រទេសកម្ពុជា ជាប្រទេសមួយ ស្ថិតនៅអាស៊ីអាគ្នេយ៍ មានព្រំប្រទល់";
    for (const [node, width] of [
      [khmer(text), 300],
      [latin(), 140],
    ] as const) {
      const lines = await linesOf(node, width);
      const [[spaces, gaps]] = widened(lines);
      expect(spaces).toBeGreaterThan(0);
      expect(gaps).toBe(0);
      expect(right(lines[0])).toBeCloseTo(width, 1);
    }
  });

  test("a long word in another script stays as it is", async () => {
    const lines = await linesOf(
      latin("Internationalization of everything"),
      130,
    );
    expect(widened(lines)[0]).toEqual([0, 0]);
  });

  test("it does that in every script, and with spaces too", async () => {
    const lines = await linesOf(latin().textJustify("inter-character"), 150);
    for (const [index, line] of lines.slice(0, -1).entries()) {
      const text = line[0].map(([text]) => text).join("");
      expect(widened(lines)[index]).toEqual([
        expect.any(Number),
        text.trimEnd().length - 1,
      ]);
      expect(right(line)).toBeCloseTo(150, 1);
    }
  });

  test("inter-word is the default", async () => {
    for (const text of [khmer(KHMER), latin()]) {
      const lines = await linesOf(text);
      expect(await linesOf(text.textJustify("inter-word"))).toEqual(lines);
    }
  });

  test("joined and right-to-left letters are not pulled apart", async () => {
    const arabic = "هذا نص عربي طويل يجب أن يلتف على عدة أسطر داخل هذا الصندوق";
    const text = Text(arabic).font("NotoSansArabic").size(16).align("justify");
    text.textJustify("inter-character");
    const lines = await linesOf(text, 160);
    expect(widened(lines)[0][0]).toBeGreaterThan(0);
    expect(widened(lines).every(([, gaps]) => gaps === 0)).toBe(true);
  });

  test("boxes in a line count as letters", async () => {
    const box = Column().size(10).bg("red");
    const lines = await linesOf(
      spread(KHMER.slice(0, 20), box, KHMER.slice(20)),
    );
    expect(right(lines[0])).toBeCloseTo(300, 1);
    const plain = await linesOf(spread(KHMER));
    expect(lines[0][5]).toBeGreaterThan(0);
    expect(lines[0][5]).toBeLessThanOrEqual((plain[0][5] ?? 0) + 1);
  });

  test("it is inherited", async () => {
    const text = () => Text(KHMER).font("NotoSansKhmer").size(16).width(300);
    const gaps = async (justify?: TextJustify) => {
      const node = TextDefault(text()).align("justify");
      if (justify != null) node.textJustify(justify);
      const metadata = await metadataOf(Column(node));
      const [child] = metadata.children ?? [];
      const inner = child.children?.[0] ?? child;
      return inner.paragraphs?.[0][0][0][5] ?? 0;
    };
    expect(await gaps()).toBe(0);
    expect(await gaps("inter-character")).toBeGreaterThan(0);
  });

  test("other values are refused", () => {
    for (const value of ["auto", "letters"]) {
      expect(() => Text("a").textJustify(value as TextJustify)).toThrow(
        `.textJustify() takes one of "inter-word", "inter-character", not "${value}".`,
      );
    }
  });
});
