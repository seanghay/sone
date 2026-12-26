import { expect, test } from "vitest";
import { Column, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const box = (width = 60, height = 40) => Column().size(width, height).bg("red");
const alpha = async (node: ReturnType<typeof box>) => {
  const at = await pixelsOf(sone(node));
  return (x: number, y: number) => at(x, y)[3];
};

test("one radius applies to every corner", async () => {
  const at = await alpha(box().rounded(12));
  for (const [x, y] of [
    [0, 0],
    [59, 0],
    [0, 39],
    [59, 39],
  ]) {
    expect(at(x, y)).toBe(0);
  }
  expect(at(30, 0)).toBe(255);
});

test("four radii apply clockwise from the top left", async () => {
  const at = await alpha(box().rounded(12, 0, 12, 0));
  expect(at(0, 0)).toBe(0);
  expect(at(59, 0)).toBe(255);
  expect(at(59, 39)).toBe(0);
  expect(at(0, 39)).toBe(255);
});

test("radii are limited to half of the shorter side", async () => {
  const pill = await sone(box().rounded(20)).raw();
  const huge = await sone(box().rounded(500)).raw();
  expect(Buffer.from(huge).equals(Buffer.from(pill))).toBe(true);
});

test("negative radii mean square corners", async () => {
  const at = await alpha(box().rounded(-10));
  expect(at(0, 0)).toBe(255);
});

test("smoothing changes the corner but not the sides", async () => {
  const plain = await sone(box().rounded(15)).raw();
  const smooth = await sone(box().rounded(15).cornerSmoothing(0.8)).raw();
  expect(Buffer.from(smooth).equals(Buffer.from(plain))).toBe(false);
  const at = await alpha(box().rounded(15).cornerSmoothing(0.8));
  expect(at(0, 0)).toBe(0);
  expect(at(30, 20)).toBe(255);
});

test("a rotated box is drawn around its middle", async () => {
  const at = await alpha(
    Column(Column().size(40, 10).bg("red").rotate(90))
      .size(40, 40)
      .padding(15, 0),
  );
  expect(at(20, 5)).toBe(255);
  expect(at(5, 20)).toBe(0);
});
