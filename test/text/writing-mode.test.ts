import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, test } from "vitest";
import {
  Column,
  Font,
  Path,
  Row,
  type SoneMetadataNode,
  Span,
  sone,
  Text,
  type TextNode,
} from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const font = (name: string) =>
  fileURLToPath(new URL(`../fixtures/fonts/${name}`, import.meta.url));

beforeAll(async () => {
  await Font.load("JP", font("NotoSansJP-subset.ttf"));
  await Font.load("Mongolian", font("NotoSansMongolian-subset.ttf"));
});

/** Letters are 20 high, and lines 30 wide. */
const text = (...children: Parameters<typeof Text>) =>
  Text(...children)
    .font("JP")
    .size(20)
    .lineHeight(1.5)
    .writingMode("vertical-rl");

const layout = async (node: TextNode) => {
  const { metadata } = await sone(Row(node)).canvasWithMetadata();
  return metadata.children?.[0] as SoneMetadataNode;
};
const linesOf = (node: SoneMetadataNode) =>
  (node.paragraphs ?? []).flatMap(([lines]) =>
    lines.map(([segments]) => segments.map(([text]) => text).join("")),
  );
const segmentsOf = (node: SoneMetadataNode) =>
  (node.paragraphs ?? []).flatMap(([lines]) =>
    lines.flatMap(([segments]) => segments),
  );
const wrapped = async (content: string, height: number) =>
  linesOf(await layout(text(content).height(height)));

/** The box around everything that is not white, as left, top, right, bottom. */
const ink = async (node: TextNode, size: [number, number]) => {
  const root = Column(node)
    .size(...size)
    .bg("white");
  const pixel = await pixelsOf(sone(root));
  const box = [size[0], size[1], 0, 0];
  for (let y = 0; y < size[1]; y++) {
    for (let x = 0; x < size[0]; x++) {
      if (pixel(x, y)[1] > 128) continue;
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], y);
      box[2] = Math.max(box[2], x + 1);
      box[3] = Math.max(box[3], y + 1);
    }
  }
  return box;
};

describe("writingMode", () => {
  test("lines run from top to bottom, and the first is on the right", async () => {
    const node = await layout(text("一二三\n四五").height(100));
    expect(node.box).toEqual([0, 0, 60, 100]);
    const places = segmentsOf(node).map(([text, x, y, width, height]) => [
      text,
      Math.round(x + width / 2),
      Math.round(y),
      Math.round(height),
    ]);
    expect(places).toEqual([
      ["一二三", 45, 0, 60],
      ["四五", 15, 0, 40],
    ]);
  });

  test("the first line can be on the left", async () => {
    const node = await layout(
      text("一二三\n四五").writingMode("vertical-lr").height(100),
    );
    const middles = segmentsOf(node).map(([, x, , width]) => x + width / 2);
    expect(middles.map(Math.round)).toEqual([15, 45]);
  });

  test("text is as high as its longest line, and wraps at its height", async () => {
    expect((await layout(text("一二三四五"))).box).toEqual([0, 0, 30, 100]);
    expect(await wrapped("一二三四五", 60)).toEqual(["一二三", "四五"]);
  });

  test("Japanese letters are upright and others lie on their side", async () => {
    // Wide and flat on the page, or high and narrow.
    const [left, top, right, bottom] = await ink(text("一"), [60, 40]);
    expect(right - left).toBeGreaterThan(3 * (bottom - top));
    const lying = await ink(text("l"), [60, 40]);
    expect(lying[2] - lying[0]).toBeGreaterThan(3 * (lying[3] - lying[1]));
  });

  test("letters are in the middle of the line", async () => {
    const [left, top, right, bottom] = await ink(text("国國"), [60, 60]);
    expect(Math.abs(left + right - 90)).toBeLessThanOrEqual(2);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(41);
  });

  test("brackets and long vowels have glyphs of their own", async () => {
    // The vowel runs down the line, and the bracket opens downwards.
    const vowel = await ink(text("ー").size(40), [60, 60]);
    expect(vowel[3] - vowel[1]).toBeGreaterThan(3 * (vowel[2] - vowel[0]));
    const bracket = await ink(text("（").size(40), [60, 60]);
    expect(bracket[2] - bracket[0]).toBeGreaterThan(bracket[3] - bracket[1]);
    // The stop is at the top right of its square instead of the bottom left.
    const stop = await ink(text("。").size(40), [60, 60]);
    expect(stop[0]).toBeGreaterThan(30);
    expect(stop[3]).toBeLessThan(20);
  });

  test("lines break between letters, but not at punctuation", async () => {
    expect(await wrapped("一二三四。五", 80)).toEqual(["一二三", "四。五"]);
    expect(await wrapped("一二三「四」", 80)).toEqual(["一二三", "「四」"]);
    expect(await wrapped("一二「っ」", 60)).toEqual(["一二", "「っ」"]);
    expect(await wrapped("スーパー", 60)).toEqual(["スーパ", "ー"]);
    expect(await wrapped("一二abc三", 60)).toEqual(["一二", "abc三"]);
  });

  test("a line can be strict about what it begins with", async () => {
    const node = text("スーパー").height(60).lineBreak("strict");
    expect(linesOf(await layout(node))).toEqual(["スー", "パー"]);
  });

  test("punctuation after a span stays with it", async () => {
    const node = text("一二", Span("三四").weight("bold"), "。五");
    expect(linesOf(await layout(node.height(80)))).toEqual([
      "一二三",
      "四。五",
    ]);
  });

  test("each line has a letter, however low the text is", async () => {
    expect(await wrapped("一二", 10)).toEqual(["一", "二"]);
  });

  test("align is about the top and the bottom", async () => {
    const top = async (align: "left" | "center" | "right") => {
      const node = await layout(text("一二").height(100).align(align));
      return Math.round(segmentsOf(node)[0][2]);
    };
    expect(await top("left")).toBe(0);
    expect(await top("center")).toBe(30);
    expect(await top("right")).toBe(60);
  });

  test("padding is where it is on the page", async () => {
    const node = await layout(text("一").padding(1, 20, 3, 4));
    expect(node.box).toEqual([0, 0, 54, 24]);
    const [, x, y, width] = segmentsOf(node)[0];
    expect([Math.round(x + width / 2), y]).toEqual([19, 1]);
    const other = await layout(
      text("一").padding(1, 20, 3, 4).writingMode("vertical-lr").width(100),
    );
    const [, left, , wide] = segmentsOf(other)[0];
    expect(Math.round(left + wide / 2)).toBe(19);
  });

  test("letters are apart by the letter spacing", async () => {
    const node = await layout(text("一二abc").letterSpacing(3));
    const plain = await layout(text("一二abc"));
    expect(node.box[3] - plain.box[3]).toBe(15);
  });

  test("boxes are upright, and as high as they are", async () => {
    const node = await layout(
      text("一", Column().size(30, 12).bg("red").marginTop(4), "二"),
    );
    expect(node.box).toEqual([0, 0, 30, 56]);
    expect(node.children?.map((child) => child.box)).toEqual([[0, 24, 30, 12]]);
  });

  test("two digits can be next to each other", async () => {
    const digits = Text("12").font("JP").size(16);
    const node = await layout(text("一", digits, "月"));
    const [box] = node.children ?? [];
    expect(box.box[2]).toBeGreaterThan(14);
    expect(Math.abs(2 * box.box[0] + box.box[2] - 30)).toBeLessThanOrEqual(1);
  });

  test("text flows around boxes at the top and the bottom", async () => {
    const box = (side: "left" | "right") =>
      Column().size(30, 40).bg("red").float(side);
    const node = await layout(text(box("left"), "一二三四五").height(80));
    expect(linesOf(node)).toEqual(["一二", "三四五"]);
    expect(node.children?.[0].box).toEqual([30, 0, 30, 40]);
    expect(segmentsOf(node).map((s) => Math.round(s[2]))).toEqual([40, 0]);

    const other = await layout(
      text(box("right"), "一二三四五").writingMode("vertical-lr").height(80),
    );
    expect(linesOf(other)).toEqual(["一二", "三四五"]);
    expect(other.children?.[0].box).toEqual([0, 40, 30, 40]);
  });

  test("Mongolian lies on its side, with the first line on the left", async () => {
    const node = await layout(
      Text("ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ")
        .font("Mongolian")
        .size(20)
        .writingMode("vertical-lr")
        .height(70),
    );
    expect(linesOf(node)).toEqual(["ᠮᠣᠩᠭᠣᠯ", "ᠪᠢᠴᠢᠭ"]);
    const [first, second] = segmentsOf(node);
    expect(first[1]).toBeLessThan(second[1]);
    expect(first[4]).toBeGreaterThan(first[3]);
  });

  test("autofit fills the width with lines", async () => {
    const node = text("一二三四五六七八九十").autofit(true);
    const { box, paragraphs } = await layout(node.width(120).height(100));
    expect(box).toEqual([0, 0, 120, 100]);
    // Three lines of up to four letters: 25 high, and 37.5 wide each.
    const heights = paragraphs?.[0][0].map(([, , height]) => height) ?? [];
    expect(heights.length).toBe(3);
    const all = heights.reduce((sum, height) => sum + height, 0);
    expect(all).toBeGreaterThan(105);
    expect(all).toBeLessThanOrEqual(113);
  });

  test("shadows fall where they do on the page", async () => {
    const node = text("一").dropShadow("0 20px 0 black");
    const [, top, , bottom] = await ink(node, [60, 60]);
    expect(bottom - top).toBeGreaterThan(18);
    const [left, , right] = await ink(node, [60, 60]);
    expect(right - left).toBeLessThan(22);
  });

  test("a gradient begins and ends with its span", async () => {
    const colors = async (angle: number) => {
      const color = `linear-gradient(${angle}deg, #f00, #00f)`;
      const node = text("一\n一", Span("國國").color(color)).size(40);
      const pixel = await pixelsOf(sone(Column(node).bg("white")));
      // The span is 40 below the top of the second line, which is on the left.
      const reds = (left: number, top: number) => {
        let [red, count] = [0, 0];
        for (let y = top; y < top + 20; y++) {
          for (let x = left; x < left + 20; x++) {
            const [r, g, b] = pixel(x, y);
            if (g > 40) continue;
            red += r / (r + b);
            count++;
          }
        }
        return red / count;
      };
      return [reds(10, 40), reds(30, 40), reds(10, 100), reds(30, 100)];
    };
    const [a, b, c, d] = await colors(180);
    expect(Math.min(a, b)).toBeGreaterThan(0.7);
    expect(Math.max(c, d)).toBeLessThan(0.3);
    const across = await colors(90);
    expect(Math.min(across[0], across[2])).toBeGreaterThan(0.55);
    expect(Math.max(across[1], across[3])).toBeLessThan(0.45);
  });

  test("text can be read from a PDF and is drawn as shapes in SVG", async () => {
    const node = () => Column(text("一二abc三")).bg("white").size(60, 140);
    const pdf = await sone(node()).pdf();
    expect(pdf.length).toBeGreaterThan(1000);
    const svg = (await sone(node()).svg()).toString();
    expect(svg).toContain("<path");
    expect(svg).not.toContain("<text");
  });

  test("it stays whole on pages", async () => {
    const pages = await sone(
      Column(Path("M0 0h10v10z").height(70), text("一二三四")),
      { pageHeight: 100 },
    ).pages();
    expect(pages.length).toBe(2);
  });

  test("other modes, and turning the text as well, are errors", async () => {
    await expect(
      // @ts-expect-error not a mode
      sone(Text("a").writingMode("sideways-rl")).png(),
    ).rejects.toThrow('Invalid writingMode "sideways-rl"');
    await expect(sone(text("a").orientation(90)).png()).rejects.toThrow(
      "cannot have both",
    );
  });
});
