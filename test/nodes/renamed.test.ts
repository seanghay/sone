import { expect, test } from "vitest";
import * as sone from "../../src/index.ts";

const { Column, Path, Photo, Row, Span, Table, Text, TextDefault } = sone;

/** Call a method that the types no longer have, as plain JavaScript would. */
const call = (node: object, name: string, ...args: unknown[]) =>
  (node as Record<string, (...args: unknown[]) => unknown>)[name](...args);

test("old names say what to use instead", () => {
  for (const node of [Column(), Row(), Text(), Path("M0 0"), Photo("a.png")]) {
    for (const [name, use] of [
      ["background", ".bg()"],
      ["borderRadius", ".rounded()"],
      ["cornerRadius", ".rounded()"],
      ["borderSmoothing", ".cornerSmoothing()"],
      ["huerotate", ".hueRotate()"],
    ]) {
      expect(() => call(node, name, 1)).toThrow(
        `.${name}() has another name in Sone 2. Use ${use}.`,
      );
    }
  }
  for (const node of [Text(), TextDefault()]) {
    expect(() => call(node, "nowrap")).toThrow('.textWrap("nowrap")');
    expect(() => call(node, "wrap", false)).toThrow('.textWrap("nowrap")');
    expect(() => call(node, "lineBreak", "knuth-plass")).toThrow("pretty");
  }
  for (const node of [Text(), TextDefault(), Span("a")]) {
    expect(() => call(node, "baseDir", "rtl")).toThrow(".direction()");
    expect(() => call(node, "textDir", "rtl")).toThrow(".direction()");
  }
  expect(() => call(Table(), "spacing", 8)).toThrow(".cellSpacing()");
  for (const node of [Column(), Text(), Path("M0 0"), Photo("a.png")]) {
    expect(() => call(node, "apply", { width: 8 })).toThrow(
      "Call the method of each property",
    );
    expect(() => call(node, "boxSizing", "border-box")).toThrow(
      "put it in a Column with the size and the padding",
    );
  }
  expect(() => call(Text(), "hyphenate")).toThrow("does not divide words");
  expect(() => call(Photo("a.png"), "preserveAspectRatio")).toThrow(
    "leave out .preserveAspectRatio()",
  );
});

test("names that still mean something keep working", () => {
  expect(Row().wrap("wrap").props.flexWrap).toBe("wrap");
  expect(Column().direction("rtl").props.direction).toBe("rtl");
  expect(Text().direction("auto").props.direction).toBe("auto");
});

test("a flex direction is not a text direction", () => {
  for (const node of [Column(), Text(), Span("a")]) {
    expect(() => call(node, "direction", "row-reverse")).toThrow(
      '.flexDirection("row-reverse")',
    );
  }
  expect(() => call(Column(), "direction", "auto")).toThrow(
    '.direction() takes "ltr" or "rtl", not "auto".',
  );
});

test("text wraps in one of four ways", async () => {
  expect(() => call(Text(), "textWrap", "greedy")).toThrow(
    '.textWrap() takes one of "wrap", "nowrap", "balance", "pretty", not "greedy".',
  );
  const text = "The quick brown fox jumps over the lazy dog and runs away";
  const lines = async (node: sone.SoneNode) => {
    const { metadata } = await sone.sone(node).canvasWithMetadata();
    const [paragraph] =
      metadata.paragraphs ?? metadata.children![0].paragraphs!;
    return paragraph[0].length;
  };
  const styled = () => Text(text).size(20).width(300);
  expect(await lines(styled())).toBeGreaterThan(1);
  expect(await lines(styled().textWrap("nowrap"))).toBe(1);
  // It is inherited, and a text can go back to the usual.
  const inside = (node: sone.TextNode) =>
    Column(TextDefault(node).textWrap("nowrap"));
  expect(await lines(inside(styled()))).toBe(1);
  expect(await lines(inside(styled().textWrap("wrap")))).toBeGreaterThan(1);
});

test("old functions say where they went", () => {
  for (const [name, use] of [
    ["render", "sone(node, config).canvas()"],
    ["renderPages", "sone(node, config).pages()"],
    ["renderWithMetadata", "sone(node, config).canvasWithMetadata()"],
    ["qrcode", 'has moved in Sone 2. Use import { qrcode } from "sone/qrcode"'],
    ["toYoloDataset", 'import { toYoloDataset } from "sone/dataset"'],
    ["toCocoDataset", 'import { toCocoDataset } from "sone/dataset"'],
  ]) {
    expect(() => call(sone, name, Column())).toThrow(use);
  }
});

test("internal helpers are gone", () => {
  expect(sone).not.toHaveProperty("fontBuilder");
  expect(sone).not.toHaveProperty("defaultLineBreakerIterator");
});

test("jpg takes its quality as the other formats do", async () => {
  const outputs = sone.sone(Column().size(40).bg("linear-gradient(red, blue)"));
  await expect(outputs.jpg(0.9 as never)).rejects.toThrow(
    ".jpg({ quality: 0.9 })",
  );
  const [best, low] = [
    await outputs.jpg(),
    await outputs.jpg({ quality: 0.1 }),
  ];
  expect(await outputs.jpg({ quality: 1 })).toEqual(best);
  expect(low.length).toBeLessThan(best.length);
  expect(await outputs.jpg({ density: 2 })).not.toEqual(best);
});
