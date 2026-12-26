import { expect, test } from "vitest";
import { toPixels } from "../../src/css/units.ts";
import {
  Column,
  Photo,
  Row,
  Span,
  sone,
  Text,
  TextDefault,
} from "../../src/index.ts";
import { qrcode } from "../../src/qrcode.ts";
import { renderExpanded } from "../fixtures/metadata.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const near = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected), `${actual}`).toBeLessThan(0.51);

const sizeOf = async (
  node: Parameters<typeof sone>[0],
  config?: Parameters<typeof sone>[1],
) => {
  const canvas = await sone(node, config).canvas();
  const { width, height } = canvas;
  canvas.delete();
  return [width, height];
};

test("em and rem become pixels", () => {
  expect(toPixels("2em", 10, 16)).toBe("20px");
  expect(toPixels("calc(1.5rem - -.5em)", 10, 16)).toBe("calc(24px - -5px)");
  expect(toPixels("0 1em 2rem red", 10, 16)).toBe("0 10px 32px red");
  expect(toPixels("lemon 5px", 10, 16)).toBe("lemon 5px");
  expect(toPixels("#2em", 10, 16)).toBe("#2em");
});

test("absolute units", async () => {
  for (const [value, pixels] of [
    ["2in", 192],
    ["2.54cm", 96],
    ["25.4mm", 96],
    ["72pt", 96],
    ["6pc", 96],
    ["40px", 40],
    ["calc(1in + 4px)", 100],
  ] as const) {
    const [width] = await sizeOf(Column().size(value, 10));
    near(width, pixels);
  }
});

test("calc mixes percentages and pixels", async () => {
  const { metadata } = await renderExpanded(
    Row(
      Column().width("calc(50% - 10px)").height(10),
      Column().width("calc((100% + 40px) / 4)").height("calc(100% - 1in)"),
    ).size(200, 196),
  );
  const [a, b] = metadata.children as { width: number; height: number }[];
  expect([a.width, a.height]).toEqual([90, 10]);
  expect([b.width, b.height]).toEqual([60, 100]);
});

test("calc works in margins, padding, gaps and insets", async () => {
  const { metadata } = await renderExpanded(
    Column(
      Column().size(10).marginLeft("calc(10% + 5px)"),
      Column().size(10).marginTop("calc(5% + 1px)"),
      Column()
        .size(10)
        .position("absolute")
        .left("calc(100% - 30px)")
        .top("calc(50% - 5px)"),
    )
      .gap("calc(5% + 1px)")
      .size(200),
  );
  const [a, b, c] = metadata.children as { x: number; y: number }[];
  expect([a.x, a.y]).toEqual([25, 0]);
  expect([b.x, b.y]).toEqual([0, 10 + 11 + 11]);
  expect([c.x, c.y]).toEqual([170, 95]);
});

test("em is the node's own text size, and rem the document's", async () => {
  const box = (width: "2em" | "2rem") => Column().size(width, 1);
  const widths = async (node: Parameters<typeof renderExpanded>[0]) => {
    const { metadata } = await renderExpanded(node);
    return (metadata.children as { width: number }[]).map((c) => c.width);
  };
  expect(await widths(Column(box("2em"), box("2rem")))).toEqual([22, 22]);
  expect(
    await widths(
      TextDefault(
        Column(box("2em"), TextDefault(box("2em"), box("2rem")).size("1.5em")),
      ).size(20),
    ),
  ).toEqual([40, 60, 40]);
});

test("text sizes and spacing take units", async () => {
  const height = async (node: ReturnType<typeof Text>) =>
    (await sizeOf(Column(node)))[1];
  expect(await height(Text("a").size("12pt").lineHeight(1))).toBe(16);
  expect(await height(Text("a").size("200%").lineHeight(1))).toBe(22);
  const spanned = Text(Span("a").size("2em")).size(20).lineHeight(1);
  expect(await height(spanned)).toBe(40);
  const [plain] = await sizeOf(Text("aaaa").size(20));
  const [spaced] = await sizeOf(Text("aaaa").size(20).letterSpacing("5mm"));
  expect(spaced - plain).toBeGreaterThan(50);
});

test("page sizes and margins take units", async () => {
  const rows = Array.from({ length: 30 }, () => Column(Text("a")).height(50));
  const pages = await sone(Column(...rows), {
    width: "210mm",
    pageHeight: "297mm",
    margin: "1in",
  }).pages();
  expect(pages).toHaveLength(2);
  near(pages[0].width, 793.7);
  near(pages[0].height, 1122.5);
});

test("a photo's height follows a width with a unit", async () => {
  const photo = Photo(qrcode("sone")).width("1in").preserveAspectRatio();
  expect(await sizeOf(photo)).toEqual([96, 96]);
});

test("percentages move a node by its own size", async () => {
  const at = await pixelsOf(
    sone(Column(Column().size(10).bg("red").translateX("100%")).size(30)),
  );
  expect(at(5, 5)[3]).toBe(0);
  expect(at(15, 5)).toEqual([255, 0, 0, 255]);
});

test("an invalid length is an error that names the property", async () => {
  for (const [node, message] of [
    [Column().width("wide" as "1px"), 'Invalid width "wide"'],
    [Column().padding("1 px" as "1px"), 'Invalid padding "1 px"'],
    [Column().rounded("50%" as "1px"), 'Invalid cornerRadius "50%"'],
    [Column().gap("calc(1px + )"), 'Invalid gap "calc(1px + )"'],
    [Text("a").letterSpacing("1vw" as "1px"), 'Invalid letterSpacing "1vw"'],
    [Text(Span("a").offsetY("up" as "1px")), 'Invalid offsetY "up"'],
    [Text("a").size("big" as "1px"), 'Invalid length "big"'],
  ] as const) {
    await expect(sone(node).png()).rejects.toThrow(message);
  }
  const node = Column().size(10);
  await expect(sone(node, { width: "2em" as "1px" }).png()).rejects.toThrow(
    'Invalid length "2em"',
  );
});
