import { expect, test } from "vitest";
import { Column, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const paint = (background: string, width = 100, height = 100) =>
  pixelsOf(sone(Column().size(width, height).bg(background)));

test("linear gradients run along their angle", async () => {
  const at = await paint("linear-gradient(90deg, red, blue)");
  const [left, middle, right] = [at(0, 50), at(50, 50), at(99, 50)];
  expect(left[0]).toBeGreaterThan(250);
  expect(right[2]).toBeGreaterThan(250);
  expect(Math.abs(middle[0] - middle[2])).toBeLessThan(6);
  // Nothing changes across it.
  expect(at(30, 5)).toEqual(at(30, 95));
});

test("direction keywords pick the corner to end at", async () => {
  const at = await paint("linear-gradient(to top right, yellow, purple)");
  expect(at(0, 99)[1]).toBeGreaterThan(240);
  expect(at(99, 0)[1]).toBeLessThan(15);
});

test("color stops land where they are placed", async () => {
  const at = await paint(
    "linear-gradient(0deg, red 0%, yellow 50%, blue 100%)",
  );
  expect(at(50, 99)[0]).toBeGreaterThan(250);
  expect(at(50, 99)[1]).toBeLessThan(10);
  expect(at(50, 50)[1]).toBeGreaterThan(245);
  expect(at(50, 0)[2]).toBeGreaterThan(245);
});

test("hex color stops", async () => {
  const at = await paint("linear-gradient(90deg, #ff0000, #00ff00)");
  expect(at(0, 0)[0]).toBeGreaterThan(250);
  expect(at(99, 0)[1]).toBeGreaterThan(250);
});

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];

test("stops in pixels are measured along the gradient", async () => {
  const at = await paint("linear-gradient(90deg, red 0px, blue 50px)");
  expect(at(50, 50)).toEqual(BLUE);
  expect(at(99, 50)).toEqual(BLUE);
  expect(at(25, 50)[0]).toBeGreaterThan(110);
  expect(at(25, 50)[0]).toBeLessThan(145);
  const hard = await paint("linear-gradient(90deg, red 5mm, blue 5mm)");
  expect(hard(18, 50)).toEqual(RED);
  expect(hard(19, 50)).toEqual(BLUE);
});

test("the first and last colors reach the corners", async () => {
  const at = await paint("linear-gradient(45deg, red, blue)", 200, 100);
  expect(at(0, 99)[0]).toBeGreaterThan(252);
  expect(at(199, 0)[2]).toBeGreaterThan(252);
  // The line is at 45 degrees even though the box is not square.
  expect(at(60, 50)).toEqual(at(80, 70));
});

test("a corner direction puts the middle color on the other corners", async () => {
  const at = await paint("linear-gradient(to top right, red, blue)", 200, 100);
  for (const [r, , b] of [at(0, 0), at(199, 99), at(100, 50)]) {
    expect(Math.abs(r - b)).toBeLessThan(5);
  }
});

test("radial gradients", async () => {
  const at = await paint("radial-gradient(circle 40px, red, blue)");
  expect(at(50, 50)[0]).toBeGreaterThan(245);
  expect(at(50, 9)).toEqual(BLUE);
  expect(at(99, 99)).toEqual(BLUE);
  expect(Math.abs(at(70, 50)[0] - at(50, 70)[0])).toBeLessThan(4);

  // An ellipse has the proportions of the box.
  const wide = await paint(
    "radial-gradient(closest-side, red, blue)",
    200,
    100,
  );
  expect(Math.abs(wide(150, 50)[0] - wide(100, 75)[0])).toBeLessThan(6);

  const corner = await paint("radial-gradient(circle at 0 100%, red, blue)");
  expect(corner(0, 99)[0]).toBeGreaterThan(250);
  expect(corner(99, 0)[2]).toBeGreaterThan(250);
});

test("conic gradients start at the top and turn clockwise", async () => {
  const at = await paint("conic-gradient(red 25%, lime 0 50%, blue 0)");
  expect(at(75, 25)).toEqual(RED);
  expect(at(75, 75)).toEqual([0, 255, 0, 255]);
  expect(at(25, 75)).toEqual(BLUE);
  expect(at(25, 25)).toEqual(BLUE);
  const turned = await paint(
    "conic-gradient(from 90deg at 20px 20px, red 90deg, blue 0)",
  );
  expect(turned(60, 60)).toEqual(RED);
  expect(turned(60, 10)).toEqual(BLUE);
});

test("repeating gradients", async () => {
  const at = await paint(
    "repeating-linear-gradient(90deg, red 0 10px, blue 0 20px)",
  );
  for (const x of [5, 25, 45, 85]) expect(at(x, 50)).toEqual(RED);
  for (const x of [15, 35, 55, 95]) expect(at(x, 50)).toEqual(BLUE);
  const rings = await paint(
    "repeating-radial-gradient(circle, red 0 10px, blue 0 20px)",
  );
  expect(rings(55, 50)).toEqual(RED);
  expect(rings(65, 50)).toEqual(BLUE);
  expect(rings(75, 50)).toEqual(RED);
  const wedges = await paint(
    "repeating-conic-gradient(red 0 45deg, blue 0 90deg)",
  );
  expect(wedges(60, 10)).toEqual(RED);
  expect(wedges(90, 40)).toEqual(BLUE);
  expect(wedges(90, 60)).toEqual(RED);
});

test("fading to transparent keeps the color", async () => {
  const at = await paint("linear-gradient(90deg, red, transparent)");
  const [r, g, b, a] = at(50, 50);
  expect([r, g, b]).toEqual([255, 0, 0]);
  expect(Math.abs(a - 127)).toBeLessThan(4);
});

test("colors mix in the space asked for", async () => {
  const middle = async (value: string) => (await paint(value))(50, 50);
  const plain = await middle("linear-gradient(red, lime)");
  const oklab = await middle("linear-gradient(in oklab, red, lime)");
  expect(plain[0]).toBeLessThan(135);
  expect(oklab[0]).toBeGreaterThan(190);
  const long = await middle(
    "linear-gradient(to bottom in hsl longer hue, red, blue)",
  );
  expect(long[1]).toBeGreaterThan(245);
  // Colors from outside sRGB mix in oklab unless told otherwise.
  const modern = await middle(
    "linear-gradient(oklch(62.8% 0.2577 29.23), lime)",
  );
  expect(Math.abs(modern[0] - oklab[0])).toBeLessThan(3);
});

test("a gradient on text and a list of gradients", async () => {
  const at = await paint(
    "linear-gradient(90deg, transparent 50%, red 0), linear-gradient(blue, blue)",
  );
  expect(at(75, 50)[2]).toBe(255);
});

test("invalid gradients say so", async () => {
  for (const value of [
    "linear-gradient(red",
    "linear-gradient()",
    "linear-gradient(red 90deg, blue)",
    "linear-gradient(in ultraviolet, red, blue)",
    "radial-gradient(circle 1px 2px, red, blue)",
  ]) {
    await expect(paint(value), value).rejects.toThrow();
  }
});
