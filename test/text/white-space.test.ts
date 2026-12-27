import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";
import {
  Column,
  Font,
  Span,
  Text,
  type TextNode,
  type WhiteSpaceCollapse,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";

beforeAll(() =>
  Font.load(
    "NotoSansJP",
    fileURLToPath(
      new URL("../fixtures/fonts/NotoSansJP-subset.ttf", import.meta.url),
    ),
  ),
);

/** Every letter is 6 px wide, and every line 20 px high. */
const mono = (...text: Parameters<typeof Text>) =>
  Text(...text)
    .font("GeistMono")
    .size(10)
    .lineHeight(2);

const layout = async (text: TextNode) => {
  const { paragraphs = [], box } = await metadataOf(text);
  const lines = paragraphs.flatMap(([lines]) => lines);
  return {
    lines: lines.map(([segments]) => segments.map(([text]) => text).join("")),
    starts: lines.map(([segments]) => segments.map(([, x]) => x)),
    height: box[3],
  };
};

describe("line breaks", () => {
  test("a blank line is as high as others", async () => {
    expect(await layout(mono("a\n\nb"))).toMatchObject({
      lines: ["a", "", "b"],
      height: 60,
    });
    expect((await layout(mono("\na"))).height).toBe(40);
    expect((await layout(mono("a\n \nb"))).height).toBe(60);
    // It has the size of the text around the line break.
    const text = mono("a", Span("\n\n").size(20), "b");
    expect((await layout(text)).height).toBe(80);
  });

  test("the last one only ends the line before it", async () => {
    expect((await layout(mono("a\n"))).height).toBe(20);
    expect((await layout(mono("a\n\n"))).height).toBe(40);
    expect((await layout(mono(""))).height).toBe(0);
  });

  test("paragraphSpacing is instead of blank lines", async () => {
    const text = (text: string) => mono(text).paragraphSpacing(5);
    expect((await layout(text("a\nb"))).height).toBe(45);
    expect((await layout(text("a\n\nb"))).height).toBe(45);
  });

  test.each(["\n", "\r\n", "\r", "\u2028", "\u2029", "\v", "\f", "\u0085"])(
    "%j is one",
    async (character) => {
      const { lines } = await layout(mono(`aa${character}bb`));
      expect(lines).toEqual(["aa", "bb"]);
    },
  );
});

describe("whiteSpaceCollapse", () => {
  const collapsed = async (
    value: WhiteSpaceCollapse,
    ...text: Parameters<typeof Text>
  ) => (await layout(mono(...text).whiteSpaceCollapse(value))).lines;

  test("preserve is the default", async () => {
    expect((await layout(mono(" a  b"))).lines).toEqual([" a  b"]);
    expect(await collapsed("preserve", " a  b\nc")).toEqual([" a  b", "c"]);
  });

  test("collapse makes one space of all there are", async () => {
    const text = "  one\n    two \t three\n";
    expect(await collapsed("collapse", text)).toEqual(["one two three"]);
    // Something that always ends a line still does.
    expect(await collapsed("collapse", "one \u2028 two")).toEqual([
      "one",
      "two",
    ]);
    // Next to a zero-width space, a line break is nothing.
    expect(await collapsed("collapse", "a\u200b\nb")).toEqual(["a\u200bb"]);
  });

  test("whatever spans there are", async () => {
    const spans = ["a ", Span(" b\n").color("red"), "\n", " c"];
    expect(await collapsed("collapse", ...spans)).toEqual(["a b c"]);
    const box = Column().size(6);
    expect(await collapsed("collapse", "a ", box, " b")).toEqual([
      "a \ufffc b",
    ]);
  });

  test("preserve-breaks keeps the line breaks", async () => {
    const text = "  one   two  \n\n   three";
    expect(await collapsed("preserve-breaks", text)).toEqual([
      "one two",
      "",
      "three",
    ]);
  });

  test("with break-spaces they all take up room", async () => {
    const text = (value: WhiteSpaceCollapse) =>
      layout(mono("aaaa    b").whiteSpaceCollapse(value).width(37));
    expect((await text("preserve")).lines).toEqual(["aaaa", "b"]);
    expect((await text("break-spaces")).lines).toEqual(["aaaa  ", "  b"]);
  });

  test("the wide space of Japanese is not seen at the end of a line", async () => {
    const text = Text("ああ\u3000あ").font("NotoSansJP").size(10);
    expect((await layout(text.width(21))).lines).toEqual(["ああ", "あ"]);
    const indent = Text("\u3000あ").font("NotoSansJP").size(10);
    expect((await layout(indent)).lines).toEqual(["\u3000あ"]);
  });

  test("other values are refused", () => {
    const value = "nowrap" as WhiteSpaceCollapse;
    expect(() => Text("a").whiteSpaceCollapse(value)).toThrow(
      '.whiteSpaceCollapse() takes one of "preserve", "collapse", "preserve-breaks", "break-spaces", not "nowrap".',
    );
  });
});

describe("tabSize", () => {
  const second = async (text: TextNode) =>
    (await layout(text)).starts[0]?.at(-1);

  test("a tab goes to the next multiple of eight spaces", async () => {
    expect(await second(mono("a\tb"))).toBe(48);
    expect(await second(mono("12345678\tb"))).toBe(96);
  });

  test("or of what is given", async () => {
    expect(await second(mono("a\tb").tabSize(4))).toBe(24);
    expect(await second(mono("a\tb").tabSize("20px"))).toBe(20);
    expect(await second(mono("a\tb").tabSize("3em"))).toBe(30);
    expect(await second(mono("a\tb").tabSize(0))).toBe(6);
    expect(() => Text("a").tabSize(-1)).toThrow(".tabSize() takes");
    await expect(layout(mono("a\tb").tabSize("wide"))).rejects.toThrow(
      'Invalid length "wide".',
    );
  });

  test("tab stops come first", async () => {
    expect(await second(mono("a\tb").tabStops(33).tabSize(4))).toBe(33);
  });
});
