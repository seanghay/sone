import { describe, expect, test } from "vitest";
import {
  Column,
  Span,
  sone,
  Text,
  TextDefault,
  type TextNode,
} from "../../src/index.ts";
import { metadataOf } from "../fixtures/metadata.ts";

type LineHeight = Parameters<TextNode["lineHeight"]>[0];

const heights = async (value: LineHeight, size: number | string = 12) => {
  const text = Text("One\nTwo", Span("!").size(8)).font("GeistMono");
  text.size(size as number).lineHeight(value);
  const { paragraphs = [] } = await metadataOf(text);
  return paragraphs.flatMap(([lines]) => lines.map(([, , height]) => height));
};

describe("lineHeight", () => {
  test("a number is a multiple of the font size", async () => {
    expect(await heights(1.5)).toEqual([18, 18]);
    expect(await heights("1.5" as LineHeight)).toEqual([18, 18]);
  });

  test("a length is as high as it says", async () => {
    expect(await heights("18px")).toEqual([18, 18]);
    expect(await heights("18pt")).toEqual([24, 24]);
    expect(await heights("0.25in")).toEqual([24, 24]);
    expect(await heights("calc(10px + 4pt)")).toEqual([15.333, 15.333]);
  });

  test("em and percentages are of the font size", async () => {
    expect(await heights("2em")).toEqual([24, 24]);
    expect(await heights("150%")).toEqual([18, 18]);
    expect(await heights("150%", "9pt")).toEqual([18, 18]);
  });

  test("letters of another size or font do not change a length", async () => {
    const text = Text(
      "a ខ្មែរ",
      Span(" c").size(20),
      "\nb",
      Span("2").superscript(),
    );
    text.font("GeistMono").size(12).lineHeight("20px");
    const { paragraphs = [] } = await metadataOf(text);
    const lines = paragraphs.flatMap(([lines]) => lines);
    expect(lines.map(([, , height]) => height)).toEqual([20, 20]);
    expect(lines[0][3]).toBe(lines[1][3]);
  });

  test("it does not change with autofit, unless it is relative", async () => {
    const height = async (value: LineHeight) => {
      const text = Text("Some words").font("GeistMono");
      const node = text.lineHeight(value).size(40).autofit();
      const { paragraphs = [] } = await metadataOf(node.width(100).height(50));
      return paragraphs[0][0][0][2];
    };
    expect(await height("30px")).toBe(30);
    expect(await height("150%")).toBe(await height(1.5));
    expect(await height("150%")).toBeLessThan(60);
  });

  test("normal leaves it to the font", async () => {
    const text = Text("One\nTwo").font("GeistMono").size(12);
    const { paragraphs = [] } = await metadataOf(text);
    const usual = paragraphs.flatMap(([lines]) => lines.map((l) => l[2]));
    expect(await heights("normal")).toEqual(usual);
    // Also within a text that has another one by default.
    const inner = Text("One").font("GeistMono").size(12).lineHeight("normal");
    const { children } = await metadataOf(
      Column(TextDefault(inner).lineHeight(3)),
    );
    expect(JSON.stringify(children)).toContain(`,${usual[0]},`);
  });

  test("it is inherited", async () => {
    const node = TextDefault(Text("One").font("GeistMono")).lineHeight("30px");
    const { height } = await sone(node).canvas();
    expect(height).toBe(30);
  });

  test("other values are refused", async () => {
    for (const value of ["tall", "-4px", "", "18 px"]) {
      await expect(heights(value as LineHeight)).rejects.toThrow(/Invalid/);
    }
  });
});
