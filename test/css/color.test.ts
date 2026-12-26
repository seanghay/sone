import { expect, test } from "vitest";
import { Column, Path, Span, sone, Text } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const colorOf = async (value: string) =>
  (await pixelsOf(sone(Column().size(4, 4).bg(value))))(1, 1);

test("reads every CSS color syntax", async () => {
  for (const [value, expected] of [
    ["RED", [255, 0, 0, 255]],
    ["#0f08", [0, 255, 0, 136]],
    ["rgb(255, 0, 0)", [255, 0, 0, 255]],
    ["rgb(255 0 0)", [255, 0, 0, 255]],
    ["rgb(255 0 0 / 50%)", [255, 0, 0, 128]],
    ["rgb(100% 0% 0%)", [255, 0, 0, 255]],
    ["rgba(0, 0, 255, 1)", [0, 0, 255, 255]],
    ["hsl(120 100% 50%)", [0, 255, 0, 255]],
    ["hsl(0.5turn, 100%, 50%)", [0, 255, 255, 255]],
    ["hwb(120 20% 40%)", [51, 153, 51, 255]],
    ["lab(50% 0 0)", [119, 119, 119, 255]],
    ["lch(50% 0 0)", [119, 119, 119, 255]],
    ["oklab(50% 0 0)", [99, 99, 99, 255]],
    ["oklch(70% 0.1 200)", [64, 177, 183, 255]],
    ["color-mix(in srgb, red, blue)", [128, 0, 128, 255]],
    ["color-mix(in srgb, red 25%, white)", [255, 191, 191, 255]],
    ["transparent", [0, 0, 0, 0]],
  ] as const) {
    const actual = await colorOf(value);
    const off = Math.max(...actual.map((v, i) => Math.abs(v - expected[i])));
    expect(off, `${value}: ${actual}`).toBeLessThanOrEqual(1);
  }
});

test("colors outside sRGB are mapped into it", async () => {
  const [r, g, b, a] = await colorOf("color(display-p3 0 1 0)");
  expect(g).toBeGreaterThan(240);
  expect(Math.max(r, b)).toBeLessThan(90);
  expect(a).toBe(255);
  expect(await colorOf("oklch(150% 0.4 20)")).toEqual([255, 255, 255, 255]);
});

test("modern colors work everywhere a color does", async () => {
  const green = "oklch(86.644% 0.294827 142.4953)";
  const box = () => Column().size(20);
  for (const node of [
    box().borderWidth(20).borderColor(green),
    box().bg(`linear-gradient(${green}, ${green})`),
    Column(Path("M0 0H20V20H0Z").fill(green)),
    Column(Path("M0 0V20H20V0Z").stroke(green).strokeWidth(30)),
    Column(Text("aaa").highlight(green).color(green).size(40)),
  ]) {
    const [r, g, b] = (await pixelsOf(sone(node)))(10, 10);
    expect([r < 3, g > 252, b < 3], JSON.stringify(node.props)).toEqual([
      true,
      true,
      true,
    ]);
  }
});

test("an invalid color is an error that names it, wherever it is", async () => {
  const bad = "reddish";
  const box = () => Column().size(20);
  for (const node of [
    box().bg(bad),
    box().bg(`linear-gradient(red, ${bad})`),
    box().bg("white").shadow(`0 1px 2px ${bad}`),
    box().borderWidth(1).borderColor(bad),
    box().borderColor(bad),
    Text("a").color(bad),
    Text("a").highlight(bad),
    Text("a").underline().underlineColor(bad),
    Text("a").strokeColor(bad),
    Text(Span("a").color(bad)),
    Text(Span("a").dropShadow(`1px 1px ${bad}`)),
    Path("M0 0H9V9Z").fill(bad),
    Path("M0 0H9V9Z").stroke(bad),
  ]) {
    await expect(sone(node).png()).rejects.toThrow(/reddish/);
  }
  await expect(sone(box(), { background: bad }).png()).rejects.toThrow(
    'Invalid color "reddish"',
  );
});
