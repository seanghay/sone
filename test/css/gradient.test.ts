import { expect, test } from "vitest";
import { isColor } from "../../src/css/gradient.ts";
import { Column, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

test("isColor identifies valid colors", () => {
  expect(isColor("#ff0000")).toBe(true);
  expect(isColor("red")).toBe(true);
  expect(isColor("rgb(255, 0, 0)")).toBe(true);
  expect(isColor("rgba(255, 0, 0, 0.5)")).toBe(true);
  expect(isColor("hsl(0, 100%, 50%)")).toBe(true);
  expect(isColor("hsla(0, 100%, 50%, 0.5)")).toBe(true);
  expect(isColor("transparent")).toBe(true);
});

test("isColor rejects invalid colors", () => {
  expect(isColor("not-a-color")).toBe(false);
  expect(isColor("")).toBe(false);
  expect(isColor("123")).toBe(false);
  expect(isColor("linear-gradient(red, blue)")).toBe(false);
});

// Additional edge case tests for isColor
test("isColor handles edge cases", () => {
  // Hex color variations
  expect(isColor("#fff")).toBe(true);
  expect(isColor("#ffff")).toBe(true); // 4-char hex with alpha
  expect(isColor("#ffffff")).toBe(true);
  expect(isColor("#ffffffff")).toBe(true); // 8-char hex with alpha

  // Case sensitivity
  expect(isColor("#FF0000")).toBe(true);
  expect(isColor("#ff0000")).toBe(true);

  // RGB variations
  expect(isColor("rgb(0, 0, 0)")).toBe(true);
  expect(isColor("rgb(255, 255, 255)")).toBe(true);
  expect(isColor("rgba(0, 0, 0, 0)")).toBe(true);
  expect(isColor("rgba(255, 255, 255, 1)")).toBe(true);
  expect(isColor("rgba(128, 128, 128, 0.5)")).toBe(true);

  // HSL variations
  expect(isColor("hsl(0, 0%, 0%)")).toBe(true);
  expect(isColor("hsl(360, 100%, 100%)")).toBe(true);
  expect(isColor("hsla(0, 0%, 0%, 0)")).toBe(true);
  expect(isColor("hsla(360, 100%, 100%, 1)")).toBe(true);

  // Invalid formats - some regex patterns are more permissive than expected
  expect(isColor("rgba(255, 255, 255)")).toBe(false); // Missing alpha
  expect(isColor("#gggggg")).toBe(false); // Invalid hex characters
  expect(isColor("#ff")).toBe(false); // Too short hex
  expect(isColor("rgb(255,255,255)")).toBe(true); // No spaces
});

test("isColor with named colors", () => {
  // Common named colors (from colors object)
  expect(isColor("red")).toBe(true);
  expect(isColor("blue")).toBe(true);
  expect(isColor("green")).toBe(true);
  expect(isColor("black")).toBe(true);
  expect(isColor("white")).toBe(true);

  // Case sensitivity for named colors
  expect(isColor("RED")).toBe(false); // Named colors are case sensitive
  expect(isColor("Blue")).toBe(false);

  // Invalid named colors
  expect(isColor("invalidcolor")).toBe(false);
  expect(isColor("redd")).toBe(false);
});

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

test("radial gradients draw nothing", async () => {
  const at = await paint("radial-gradient(circle, red, blue)");
  expect(at(50, 50)).toEqual([0, 0, 0, 0]);
});
