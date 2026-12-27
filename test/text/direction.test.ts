import { describe, expect, test } from "vitest";
import {
  Column,
  Span,
  Text,
  type TextAlign,
  TextDefault,
  type TextNode,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";

/** With the direction of the first letter that has one. */
const text = (...parts: Parameters<typeof Text>) =>
  Text(...parts)
    .font("GeistMono", "NotoSansHebrew")
    .size(10)
    .direction("auto");

/** What each line shows from left to right, and where that begins. */
const layout = async (node: TextNode) => {
  const { paragraphs = [] } = await metadataOf(node);
  const lines = paragraphs.flatMap(([lines]) => lines);
  return lines.map(([segments]) =>
    [...segments]
      .sort(([, a], [, b]) => a - b)
      .map(([text, x, , width]) => ({ text, x, end: x + width })),
  );
};
const shown = async (node: TextNode) =>
  (await layout(node)).map((line) =>
    line.map(({ text }) => text.trim()).filter((text) => text !== ""),
  );

describe("align", () => {
  const edges = async (node: TextNode) => {
    const lines = await layout(node.width(200));
    return lines.map((line) => [
      Math.round(line[0]?.x ?? -1),
      Math.round(line.at(-1)?.end ?? -1),
    ]);
  };

  test("text begins at its own side", async () => {
    expect((await edges(text("abc")))[0]?.[0]).toBe(0);
    expect((await edges(text("אבג")))[0]?.[1]).toBe(200);
    expect((await edges(text("abc").direction("rtl")))[0]?.[1]).toBe(200);
    expect((await edges(text("אבג").direction("ltr")))[0]?.[0]).toBe(0);
  });

  test("the first letter decides for all paragraphs", async () => {
    const [latin, hebrew] = await edges(text("abc\nאבג"));
    expect([latin?.[0], hebrew?.[0]]).toEqual([0, 0]);
    // Without "auto", it is from left to right.
    const usual = Text("אבג").font("NotoSansHebrew").size(10);
    expect((await edges(usual))[0]?.[0]).toBe(0);
  });

  test("start and end depend on the direction, left and right do not", async () => {
    const at = async (align: TextAlign, letters: string) => {
      const [[left, right] = []] = await edges(text(letters).align(align));
      return left === 0 ? "left" : right === 200 ? "right" : "neither";
    };
    expect(await at("start", "abc")).toBe("left");
    expect(await at("end", "abc")).toBe("right");
    expect(await at("start", "אבג")).toBe("right");
    expect(await at("end", "אבג")).toBe("left");
    expect(await at("left", "אבג")).toBe("left");
    expect(await at("right", "אבג")).toBe("right");
    expect(await at("center", "abc")).toBe("neither");
  });

  test("the last line of justified text begins at its own side", async () => {
    const lines = await edges(text("אבג דהו ".repeat(8)).align("justify"));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines[0]).toEqual([0, 200]);
    expect(lines.at(-1)?.[1]).toBe(200);
    expect(lines.at(-1)?.[0]).toBeGreaterThan(0);
  });

  test("alignLast is for the last line of each paragraph", async () => {
    const long = "aaaa bbbb cccc dddd eeee ffff gggg hhhh";
    const lines = await edges(
      text(`${long}\n${long}`).align("justify").alignLast("center"),
    );
    expect(lines).toHaveLength(4);
    expect(lines[0]).toEqual([0, 200]);
    expect(lines[1]?.[0]).toBe(200 - (lines[1]?.[1] ?? 0));
    expect(lines[3]).toEqual(lines[1]);
    const full = await edges(text("aa bb").alignLast("justify"));
    expect(full).toEqual([[0, 200]]);
    const right = await edges(text("aa bb").align("left").alignLast("right"));
    expect(right[0]?.[1]).toBe(200);
  });

  test("they are inherited, and other values are refused", async () => {
    const node = text("aa bb").width(200);
    const { children = [] } = await metadataOf(
      Column(TextDefault(node).align("left").alignLast("end")),
    );
    const [[[[segment]] = []] = []] = children[0]?.paragraphs ?? [];
    expect(segment?.[0]?.[1]).toBe(170);
    expect(() => Text("a").align("middle" as "center")).toThrow(
      '.align() takes one of "left", "right", "center", "justify", "start", "end", not "middle".',
    );
    expect(() => Text("a").alignLast("last" as "auto")).toThrow(
      '.alignLast() takes one of "auto",',
    );
  });
});

describe("text in both directions", () => {
  test("spans are in the order that they are read in", async () => {
    // From the right: the Hebrew, the red Hebrew, and then the Latin.
    const node = text("אבג ", Span("דהו").color("red"), " abc");
    expect(await shown(node)).toEqual([["abc", "דהו", "אבג"]]);
    const latin = text("abc ", Span("אבג").color("red"), Span(" דהו"), " def");
    expect(await shown(latin)).toEqual([["abc", "דהו", "אבג", "def"]]);
  });

  test("numbers are read from the left among it", async () => {
    const [line = []] = await layout(text("אבג 123 דהו"));
    const width = (line.at(-1)?.end ?? 0) - (line[0]?.x ?? 0);
    const parts = ["אבג", "123", "דהו"].map(async (part) => {
      const [[segment] = []] = await layout(text(part));
      return (segment?.end ?? 0) - (segment?.x ?? 0);
    });
    const sum = (await Promise.all(parts)).reduce((a, b) => a + b, 0);
    // With a space of 6 on both sides, and no gap.
    expect(width).toBeCloseTo(sum + 12, 1);
  });

  test("it is as wide with letter spacing", async () => {
    const width = async (part: string) => {
      const node = text(part).letterSpacing(3);
      return (await metadataOf(Column(node.alignSelf("flex-start"))))
        .children?.[0]?.box[2];
    };
    const [whole, a, b, c] = await Promise.all(
      ["אבג 123 דהו", "אבג", "123", "דהו"].map(width),
    );
    expect(whole).toBeCloseTo((a ?? 0) + (b ?? 0) + (c ?? 0) + 18, 1);
  });

  test("a span can have a direction of its own", async () => {
    const node = text("abc ", Span("אבג, 12").direction("rtl"), " def");
    const [line = []] = await layout(node);
    expect(line[0]?.text.trim()).toBe("abc");
    expect(line.at(-1)?.text.trim()).toBe("def");
  });
});
