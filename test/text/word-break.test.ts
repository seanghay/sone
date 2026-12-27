import { describe, expect, test } from "vitest";
import {
  Column,
  Span,
  Text,
  TextDefault,
  type TextNode,
  type WordBreak,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";

const TEXT = "សាលារាជធានី រាជធានីភ្នំពេញ ព្រះរាជាណាចក្រកម្ពុជា";
const JAPANESE = "日の文は の文に白を は日の文";

const khmer = (...text: Parameters<typeof Text>) =>
  Text(...text)
    .font("NotoSansKhmer")
    .size(20);

const linesOf = async (text: TextNode, width: number) => {
  const { paragraphs = [] } = await metadataOf(text.width(width));
  const lines = paragraphs.flatMap(([lines]) => lines);
  return lines.map(([segments]) =>
    segments
      .map(([text]) => text)
      .join("")
      .trim(),
  );
};

describe("wordBreak", () => {
  test("keep-all only ends lines at spaces", async () => {
    const words = TEXT.split(" ");
    const usual = await linesOf(khmer(TEXT), 190);
    expect(usual).not.toEqual(words);
    const kept = await linesOf(khmer(TEXT).wordBreak("keep-all"), 190);
    expect(kept).toEqual(words);
  });

  test("in Chinese and Japanese too", async () => {
    const text = () => Text(JAPANESE).size(20);
    expect(await linesOf(text(), 70)).not.toEqual(JAPANESE.split(" "));
    const kept = await linesOf(text().wordBreak("keep-all"), 70);
    expect(kept).toEqual(JAPANESE.split(" "));
  });

  test("what is too long for a line breaks after a word", async () => {
    const usual = await linesOf(khmer(TEXT.replaceAll(" ", "")), 220);
    const text = khmer(TEXT.replaceAll(" ", "")).wordBreak("keep-all");
    const kept = await linesOf(text, 220);
    expect(kept).toEqual(usual);
    // Narrower than any word: letters are all there is left.
    const narrow = await linesOf(khmer("រាជធានី").wordBreak("keep-all"), 30);
    expect(narrow.length).toBeGreaterThan(1);
    expect(narrow.join("")).toBe("រាជធានី");
  });

  test("words can be made of several pieces", async () => {
    const text = khmer("សាលារាជធានី រាជ", Span("ធានី").color("red"), "ភ្នំពេញ");
    const kept = await linesOf(text.wordBreak("keep-all"), 190);
    expect(kept).toEqual(["សាលារាជធានី", "រាជធានីភ្នំពេញ"]);
  });

  test("zero-width spaces and line breaks still count", async () => {
    const text = khmer("រាជធានី\u200bភ្នំពេញ\nកម្ពុជា").wordBreak("keep-all");
    const kept = await linesOf(text, 80);
    expect(kept.map((line) => line.replaceAll("\u200b", ""))).toEqual([
      "រាជធានី",
      "ភ្នំពេញ",
      "កម្ពុជា",
    ]);
  });

  test("other scripts are not affected", async () => {
    const text = () =>
      Text("well-known things to do").font("GeistMono").size(10);
    for (const width of [40, 70, 100]) {
      const kept = await linesOf(text().wordBreak("keep-all"), width);
      expect(kept.join(" ").replaceAll("- ", "-")).toBe(
        "well-known things to do",
      );
    }
  });

  test("works with balance and pretty", async () => {
    for (const wrap of ["balance", "pretty"] as const) {
      const text = khmer(TEXT).wordBreak("keep-all").textWrap(wrap);
      for (const line of await linesOf(text, 260)) {
        expect(TEXT.split(" ")).toEqual(
          expect.arrayContaining(line.split(" ")),
        );
      }
    }
  });

  test("it is inherited, and other values are refused", async () => {
    const node = TextDefault(khmer(TEXT).width(190)).wordBreak("keep-all");
    const metadata = JSON.stringify(await metadataOf(Column(node)));
    expect(metadata).toContain('"រាជធានីភ្នំពេញ');
    expect(() => Text("a").wordBreak("break-word" as WordBreak)).toThrow(
      '.wordBreak() takes one of "normal", "break-all", "keep-all", not "break-word".',
    );
  });
});
