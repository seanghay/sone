import { describe, expect, test } from "vitest";
import {
  Column,
  type DecorationStyle,
  Span,
  sone,
  Text,
  TextDefault,
  type TextNode,
} from "../../src/index.ts";
import { layoutText } from "../fixtures/paragraph.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = [255, 0, 0, 255];
const WHITE = [255, 255, 255, 255];

const png = (node: TextNode) =>
  sone(Column(node.font("GoogleSans").size(20))).png();
const widthOf = async (...children: TextNode["children"]) => {
  const props = { font: ["GoogleSans"], size: 20 };
  const [{ paragraph }] = await layoutText(children, Number.NaN, props);
  return paragraph.lines[0].width;
};
const textOf = async (node: TextNode) => {
  const { metadata } = await sone(node).canvasWithMetadata();
  return metadata.text?.map((part) =>
    typeof part === "string" ? part : part[0],
  );
};

describe("font features", () => {
  test("aligned digits are all as wide", async () => {
    const ones = await widthOf("1111");
    expect(await widthOf("8888")).not.toBeCloseTo(ones, 0);
    expect(await widthOf(Span("1111").tabularNums())).toBeCloseTo(
      await widthOf(Span("8888").tabularNums()),
      1,
    );
  });

  test("a feature does not reach text without it", async () => {
    // The same letters, one after the other, share cached shapes.
    const plain = await widthOf("1111");
    const aligned = await widthOf(Span("1111").tabularNums());
    expect(aligned).not.toBe(plain);
    expect(await widthOf("1111")).toBe(plain);
    expect(await widthOf("1111", Span("1111").tabularNums())).toBeCloseTo(
      plain + aligned,
      1,
    );
  });

  test("features add up, and can be turned off again", async () => {
    const node = Text(Span("1/2").fractions(), Span("1").tabularNums(false));
    const text = async (node: TextNode) => png(node);
    expect(await text(node.tabularNums())).toEqual(
      await text(
        Text(
          Span("1/2").fractions().tabularNums(),
          Span("1").fontFeature("tnum", 0),
        ),
      ),
    );
    expect(Span("a").fontFeature("ss01", true).props.fontFeatures).toEqual({
      ss01: 1,
    });
  });

  test("small caps and fractions draw other glyphs", async () => {
    expect(await png(Text("abc").smallCaps())).not.toEqual(
      await png(Text("abc")),
    );
    expect(await png(Text("1/2").fractions())).not.toEqual(
      await png(Text("1/2")),
    );
  });

  test("a wrong tag is an error", async () => {
    expect(() => Text("a").fontFeature("tabular")).toThrow(
      'four-letter tags such as "tnum", not "tabular"',
    );
    const node = Text("a");
    node.props.fontFeatures = { é12: 1 };
    await expect(png(node)).rejects.toThrow('Invalid font feature "é12"');
  });
});

describe("textTransform", () => {
  test("changes the case", async () => {
    expect(await textOf(Text("Straße").textTransform("uppercase"))).toEqual([
      "STRASSE",
    ]);
    expect(await textOf(Text("ABC").textTransform("lowercase"))).toEqual([
      "abc",
    ]);
    expect(
      await textOf(
        Text("the well-known 2nd “don't” état").textTransform("capitalize"),
      ),
    ).toEqual(["The Well-Known 2nd “Don't” État"]);
  });

  test("spans take it from the text, and can undo it", async () => {
    const node = Text("a", Span("b"), Span("c").textTransform("none"));
    expect(await textOf(node.textTransform("uppercase"))).toEqual([
      "A",
      "B",
      "c",
    ]);
  });

  test("a word can go on in the next span", async () => {
    const node = Text("hel", Span("lo wor"), Span("ld"), " x");
    expect(await textOf(node.textTransform("capitalize"))).toEqual([
      "Hel",
      "lo Wor",
      "ld",
      " X",
    ]);
    const mixed = Text("un", Span("known word").textTransform("capitalize"));
    expect(await textOf(mixed)).toEqual(["un", "known Word"]);
  });

  test("is inherited, and leaves the nodes as they were", async () => {
    const node = Text("abc");
    const { metadata } = await sone(
      TextDefault(node).textTransform("uppercase"),
    ).canvasWithMetadata();
    expect(JSON.stringify(metadata)).toContain('"ABC"');
    expect(node.children).toEqual(["abc"]);
  });
});

describe("superscript and subscript", () => {
  test("use the glyphs of the font if it has all of them", async () => {
    expect(await png(Text(Span("2").superscript()))).toEqual(
      await png(Text(Span("2").fontFeature("sups"))),
    );
    expect(await png(Text(Span("2").subscript()))).toEqual(
      await png(Text(Span("2").fontFeature("subs"))),
    );
  });

  test("are smaller letters otherwise", async () => {
    const width = async (
      text: string,
      script?: "superscript" | "subscript",
    ) => {
      const span = Span(text).font("GeistMono").size(20);
      if (script) span[script]();
      return widthOf(span);
    };
    const full = await width("ñ");
    expect(await width("ñ", "superscript")).toBeCloseTo(full * 0.65, 1);
    expect(await width("ñ", "subscript")).toBeCloseTo(full * 0.65, 1);
  });

  test("do not move the line apart", async () => {
    const height = async (...children: TextNode["children"]) => {
      const props = { font: ["GeistMono"], size: 20, lineHeight: 1.4 };
      const [{ paragraph }] = await layoutText(children, Number.NaN, props);
      return paragraph.height;
    };
    expect(await height("x", Span("ñ").superscript())).toBeCloseTo(
      await height("x"),
      1,
    );
  });

  test("a wrong value is an error", async () => {
    const node = Text("a");
    node.props.script = "above" as "super";
    await expect(png(node)).rejects.toThrow('Invalid script "above"');
  });
});

describe("decorations", () => {
  /** How much of each row of a text of wide spaces is red, from 0 to 1. */
  const rows = async (change: (text: TextNode) => unknown) => {
    const text = Text("\u2003\u2003").font("GoogleSans").size(40);
    change(text.underlineColor("red").overlineColor("red"));
    text.lineThroughColor("red");
    const at = await pixelsOf(sone(Column(text).padding(20).bg("white")));
    const found = Array.from({ length: 85 }, (_, y) => 1 - at(40, y)[1] / 255);
    const thickness = found.reduce((sum, red) => sum + red, 0);
    /** From the top of the image to the middle of the line. */
    const middle = found.reduce((sum, red, y) => sum + red * y, 0) / thickness;
    return { found, thickness, middle, at };
  };

  test("are as thick as asked for", async () => {
    const thickness = async (change: Parameters<typeof rows>[0]) =>
      (await rows(change)).thickness;
    expect(await thickness((t) => t.underline(4))).toBeCloseTo(4, 1);
    expect(await thickness((t) => t.overline(6))).toBeCloseTo(6, 1);
    expect(await thickness((t) => t.lineThrough(2))).toBeCloseTo(2, 1);
    expect(await thickness((t) => t.underline("3pt"))).toBeCloseTo(4, 1);
    expect(await thickness((t) => t.underline(0))).toBe(0);
    // It depends on the font size.
    expect(await thickness((t) => t.underline())).toBeCloseTo(3.2, 1);
  });

  test("underlineOffset is from the baseline", async () => {
    const at = async (offset: number) =>
      (await rows((t) => t.underline(4).underlineOffset(offset))).middle;
    expect((await at(10)) - (await at(2))).toBeCloseTo(8, 1);
    expect((await at(2)) - (await at(-6))).toBeCloseTo(8, 1);
  });

  test("double is two lines with a gap", async () => {
    const single = await rows((t) => t.underline(3));
    const double = await rows((t) => t.underline(3).underlineStyle("double"));
    expect(double.thickness).toBeCloseTo(6, 1);
    expect(double.middle - single.middle).toBeCloseTo(3, 1);
    expect(double.found[Math.round(double.middle)]).toBe(0);
  });

  test("dashed and dotted lines have gaps", async () => {
    for (const style of ["dashed", "dotted"] as DecorationStyle[]) {
      const { found, at } = await rows((t) => t.underline(4));
      const y = found.indexOf(1);
      const styled = await rows((t) => t.underline(4).underlineStyle(style));
      const row = (at: typeof styled.at) =>
        Array.from({ length: 60 }, (_, x) => String(at(25 + x, y)));
      expect(row(at)).not.toContain(String(WHITE));
      expect(row(styled.at)).toContain(String(WHITE));
      expect(row(styled.at)).toContain(String(RED));
    }
  });

  test("go on from one span to the next", async () => {
    const wavy = (...children: TextNode["children"]) =>
      png(
        Text(...children)
          .underline(2)
          .underlineStyle("wavy"),
      );
    // Tags keep spans apart in the layout, but look the same.
    expect(
      await wavy("mm ", Span("mm ").tag("a"), Span("mm").tag("b")),
    ).toEqual(await wavy("mm mm mm"));
  });

  test("a highlight is behind the lines of its neighbours", async () => {
    const at = await pixelsOf(
      sone(
        Text(
          Span("\u2003").underline(6).underlineColor("red"),
          Span("\u2003").highlight("blue").underline(6).underlineColor("red"),
        )
          .font("GoogleSans")
          .size(40),
      ),
    );
    const column = (x: number) =>
      Array.from({ length: 50 }, (_, y) => String(at(x, y)));
    const lines = (x: number) =>
      column(x).filter((color) => color === String(RED)).length;
    expect(lines(20)).toBeGreaterThan(4);
    expect(lines(60)).toBe(lines(20));
  });

  test("wrong values are errors", async () => {
    const node = Text("a").underline(2);
    await expect(
      png(node.underlineStyle("zigzag" as DecorationStyle)),
    ).rejects.toThrow('Invalid underlineStyle "zigzag"');
    await expect(png(Text("a").overline("thick" as "auto"))).rejects.toThrow(
      "thick",
    );
  });
});

test("SVG has outlines of letters it cannot describe", async () => {
  const svg = async (node: TextNode) =>
    (await sone(node.font("GoogleSans").size(20)).svg()).toString();
  const plain = await svg(Text("Caps"));
  expect(plain).toContain("<text");
  expect(plain).not.toContain("<path");
  const nodes = [
    Text("Caps").smallCaps(),
    Text("Caps").textScale(0.8),
    Text("Caps").fontVariation("GRAD", 100),
    Text("Caps").smallCaps().color("linear-gradient(red, blue)"),
  ];
  for (const node of nodes) {
    const outlined = await svg(node);
    expect(outlined).toContain("<path");
    expect(outlined).not.toContain("<text");
  }
});

test("spaces between right-to-left spans are where they belong", async () => {
  const words = (...children: TextNode["children"]) =>
    sone(
      Text(...children)
        .font("NotoSansArabic")
        .size(20)
        .direction("rtl"),
    ).png();
  expect(await words("مرحبا ", Span("بالعالم ").tag("a"), "نص")).toEqual(
    await words("مرحبا بالعالم نص"),
  );
});
