import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";
import {
  Column,
  Font,
  Grid,
  type LineBreak,
  Span,
  Text,
  TextDefault,
  type TextNode,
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

/** Every letter is 6 px wide. */
const mono = (...text: Parameters<typeof Text>) =>
  Text(...text)
    .font("GeistMono", "NotoSansJP", "NotoSansKhmer")
    .size(10);

const linesOf = async (text: TextNode, letters?: number) => {
  const node = letters == null ? text : text.width(letters * 6 + 1);
  const { paragraphs = [] } = await metadataOf(node);
  return paragraphs
    .flatMap(([lines]) => lines)
    .map(([segments]) => segments.map(([text]) => text).join(""));
};

describe("where lines end is the same as in Chrome", () => {
  test.each([
    ["well-known", 6, ["well-", "known"]],
    ["a -1 b", 4, ["a -1", "b"]],
    ["one/two", 5, ["one/t", "wo"]],
    ["what?yes", 6, ["what?", "yes"]],
    ["call(me)", 6, ["call(m", "e)"]],
    ["aa (bb) cc", 5, ["aa", "(bb)", "cc"]],
    ["50 % off!", 5, ["50 %", "off!"]],
    ["aaaa\u00a0bb cc", 6, ["aaaa\u00a0b", "b cc"]],
    ["aa\u2060bb cc", 5, ["aa\u2060bb", "cc"]],
    ["aaaa\u200bbbbb", 6, ["aaaa\u200b", "bbbb"]],
    ["aaaaaaaa", 5, ["aaaaa", "aaa"]],
    ["aa aaaaaaaa", 5, ["aa", "aaaaa", "aaa"]],
  ])("%j", async (text, letters, lines) => {
    expect(await linesOf(mono(text), letters)).toEqual(lines);
  });

  test("URLs and phone numbers stay whole while they fit", async () => {
    expect(await linesOf(mono("Tel. 012-345-678"), 12)).toEqual([
      "Tel.",
      "012-345-678",
    ]);
    expect(await linesOf(mono("012-345-678"), 6)).toEqual([
      "012-",
      "345-",
      "678",
    ]);
  });
});

describe("spans do not change where lines end", () => {
  test("a comma stays with the word before it", async () => {
    const text = mono("one two", Span("four").weight("bold"), ", six");
    expect(await linesOf(text, 11)).toEqual(["one", "twofour,", "six"]);
  });

  test("so does what a non-breaking space joins", async () => {
    const text = mono("aa 10", Span("\u00a0km").color("red"), " bb");
    expect(await linesOf(text, 6)).toEqual(["aa", "10\u00a0km", "bb"]);
  });

  test("a word can consist of several", async () => {
    const text = mono("aa b", Span("c").color("red"), "d ee");
    expect(await linesOf(text, 4)).toEqual(["aa", "bcd", "ee"]);
  });

  test("a comma does not follow a photo to the next line", async () => {
    const dot = Column().size(12);
    expect(await linesOf(mono("aaa ", dot, ", bb"), 6)).toEqual([
      "aaa",
      "\ufffc, bb",
    ]);
  });

  test("a mark stays on the letter before it", async () => {
    const text = mono("aaae", Span("\u0301").color("red"), "b");
    expect(await linesOf(text, 4)).toEqual(["aaae\u0301", "b"]);
    expect(await linesOf(text, 1)).toEqual(["a", "a", "a", "e\u0301", "b"]);
  });

  test("but in Khmer a new one is a new word", async () => {
    const khmer = (...text: Parameters<typeof Text>) =>
      Text(...text)
        .font("NotoSansKhmer")
        .size(10);
    // As one text, no dictionary knows where the words are.
    expect(await linesOf(khmer("អនុញ្ញាតបើកឱសថ").width(70))).not.toContain("ឱសថ");
    const text = khmer("អនុញ្ញាតបើក", Span("ឱសថ").weight("bold")).width(70);
    expect(await linesOf(text)).toEqual(["អនុញ្ញាតបើក", "ឱសថ"]);
    // It is not one if it goes on with a mark, or below the letter before it.
    const letter = khmer("កក", Span("ា").color("red"), "ក្", "ក").width(12);
    for (const line of await linesOf(letter)) expect(line).not.toMatch(/^ា|្$/);
    const kept = khmer("កកក", "កកក").wordBreak("keep-all").width(300);
    expect(await linesOf(kept)).toEqual(["កកកកកក"]);
  });

  test("nowrap keeps one on a line", async () => {
    const text = () => mono("aaa ", Span("b c d").textWrap("nowrap"), " ee");
    expect(await linesOf(text(), 6)).toEqual(["aaa", "b c d", "ee"]);
    // It runs over the end if it has to.
    expect(await linesOf(text(), 4)).toEqual(["aaa", "b c d", "ee"]);
    expect(() => Span("a").textWrap("balance" as "nowrap")).toThrow(
      '.textWrap() takes one of "nowrap", not "balance".',
    );
  });
});

describe("lineBreak", () => {
  const of = (value: LineBreak, text: string, letters: number) =>
    linesOf(Text(text).font("NotoSansJP").size(6).lineBreak(value), letters);

  test("says what a line may begin with", async () => {
    expect(await of("strict", "あああー", 3)).toEqual(["ああ", "あー"]);
    expect(await of("normal", "あああー", 3)).toEqual(["あああ", "ー"]);
    expect(await of("auto", "あああー", 3)).toEqual(["あああ", "ー"]);
    for (const value of ["strict", "normal", "loose", "auto"] as const) {
      expect(await of(value, "あああ。", 3)).toEqual(["ああ", "あ。"]);
    }
    expect(await of("anywhere", "あああ。", 3)).toEqual(["あああ", "。"]);
  });

  test("anywhere fills every line", async () => {
    const text = mono("one two, three").lineBreak("anywhere");
    expect(await linesOf(text, 6)).toEqual(["one tw", "o, thr", "ee"]);
  });

  test("the names from 1.4 say what to use", () => {
    expect(() => Text("a").lineBreak("knuth-plass" as LineBreak)).toThrow(
      '.textWrap("pretty")',
    );
    expect(() => Text("a").lineBreak("greedy" as LineBreak)).toThrow(
      '.textWrap("wrap")',
    );
    expect(() => Text("a").lineBreak("hard" as LineBreak)).toThrow(
      '.lineBreak() takes one of "auto",',
    );
  });
});

describe("wordBreak", () => {
  test("break-all fills lines, but not with punctuation", async () => {
    const text = (value: "normal" | "break-all") =>
      mono("one twelve, three").wordBreak(value);
    expect(await linesOf(text("normal"), 7)).toEqual([
      "one",
      "twelve,",
      "three",
    ]);
    expect(await linesOf(text("break-all"), 7)).toEqual([
      "one twe",
      "lve, th",
      "ree",
    ]);
  });

  test("the phrases of Japanese are given with zero-width spaces", async () => {
    const text = Text("データを\u200b安全に\u200b保存できます").font(
      "NotoSansJP",
    );
    expect(await linesOf(text.size(6).wordBreak("keep-all"), 8)).toEqual([
      "データを\u200b安全に\u200b",
      "保存できます",
    ]);
    expect(() => Text("a").wordBreak("auto-phrase" as "normal")).toThrow(
      "zero-width space",
    );
  });
});

describe("overflowWrap", () => {
  test("normal lets a word run over the end", async () => {
    const text = mono("aa bbbbbbbb cc").overflowWrap("normal");
    expect(await linesOf(text, 4)).toEqual(["aa", "bbbbbbbb", "cc"]);
  });

  test("anywhere lets a box be as narrow as a letter", async () => {
    const width = async (value: "break-word" | "anywhere") => {
      const text = mono("aaaaaaaa").overflowWrap(value);
      const root = Grid(text, Text("")).columns("min-content", "1fr");
      const { children = [] } = await metadataOf(root.width(100));
      return children[0]?.box[2];
    };
    expect(await width("break-word")).toBe(48);
    expect(await width("anywhere")).toBe(6);
  });
});

describe("hyphens", () => {
  const WORD = "inter\u00adnation\u00adal";

  test("a line can end at a soft hyphen, which it then shows", async () => {
    expect(await linesOf(mono(WORD), 20)).toEqual([WORD]);
    expect(await linesOf(mono(WORD), 12)).toEqual([
      "inter\u00adnation\u00ad-",
      "al",
    ]);
    expect(await linesOf(mono(WORD), 8)).toEqual([
      "inter\u00ad-",
      "nation\u00adal",
    ]);
  });

  test("it has room for the hyphen", async () => {
    expect(await linesOf(mono("aaa bbb\u00adccc"), 7)).toEqual([
      "aaa",
      "bbb\u00adccc",
    ]);
    expect(await linesOf(mono("aaa bbb\u00adccc"), 8)).toEqual([
      "aaa bbb\u00ad-",
      "ccc",
    ]);
  });

  test("the hyphen is that of the font", async () => {
    const text = Text("inter\u00adnational").font("GoogleSans").size(10);
    const [first] = await linesOf(text.width(40));
    expect(first).toBe("inter\u00ad\u2010");
  });

  test("it can be something else, or nothing", async () => {
    const text = mono(WORD).hyphenateCharacter("=");
    expect(await linesOf(text, 7)).toEqual([
      "inter\u00ad=",
      "nation\u00ad=",
      "al",
    ]);
    const none = mono(WORD).hyphenateCharacter("");
    expect(await linesOf(none, 6)).toEqual([
      "inter\u00ad",
      "nation\u00ad",
      "al",
    ]);
  });

  test("none takes no notice of them", async () => {
    const text = mono(`aa ${WORD}`).hyphens("none");
    expect(await linesOf(text, 14)).toEqual(["aa", WORD]);
  });

  test("there are no dictionaries", () => {
    expect(() => Text("a").hyphens("auto" as "none")).toThrow("soft hyphen");
  });

  test("works with even lines and with vertical ones", async () => {
    const text = `one ${WORD} two ${WORD}`;
    for (const wrap of ["balance", "pretty"] as const) {
      const lines = await linesOf(mono(text).textWrap(wrap), 12);
      expect(lines.join("").replaceAll("-", "").replaceAll(" ", "")).toBe(
        text.replaceAll(" ", ""),
      );
      for (const line of lines) expect(line.length).toBeLessThanOrEqual(15);
    }
    const node = mono(WORD).writingMode("vertical-rl").height(49);
    expect(await linesOf(node)).toEqual(["inter\u00ad-", "nation\u00adal"]);
  });
});

describe("textWrap", () => {
  test("balance divides no word that fits on a line", async () => {
    for (let letters = 13; letters < 40; letters += 1) {
      const text = mono("Internationalization of it").textWrap("balance");
      const lines = await linesOf(text, letters);
      if (letters >= 20) expect(lines[0]).toMatch(/^Internationalization/);
      expect(lines.join("").replaceAll(" ", "")).toBe(
        "Internationalizationofit",
      );
    }
  });
});

test("all of these are inherited", async () => {
  const text = mono("aa in\u00adter, bbbbbbbb");
  const node = TextDefault(text.width(31))
    .hyphens("none")
    .overflowWrap("normal")
    .lineBreak("strict")
    .hyphenateCharacter("=");
  const { children = [] } = await metadataOf(Column(node));
  const [[lines]] = children[0]?.paragraphs ?? [[[]]];
  expect(lines.map(([segments]) => segments.map(([t]) => t).join(""))).toEqual([
    "aa",
    "in\u00adter,",
    "bbbbbbbb",
  ]);
});
