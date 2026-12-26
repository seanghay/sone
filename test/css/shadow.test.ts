import { expect, test } from "vitest";
import { Column, Photo, sone } from "../../src/index.ts";
import { qrcode } from "../../src/qrcode.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

/** A 40px box in the middle of a 100px canvas. */
const scene = (change: (box: ReturnType<typeof Column>) => unknown) => {
  const box = Column().size(40);
  change(box);
  return pixelsOf(sone(Column(box).padding(30).size(100)));
};

test("a shadow is offset, and its color may come first", async () => {
  for (const value of [
    "10px 0 red",
    "red 10px 0",
    "calc(1in - 86px) 0 0 red",
  ]) {
    const at = await scene((box) => box.bg("white").shadow(value));
    expect(at(75, 50), value).toEqual([255, 0, 0, 255]);
    expect(at(25, 50)[3], value).toBe(0);
  }
});

test("decimals and negative offsets", async () => {
  const at = await scene((box) => box.bg("white").shadow("-10.0px .4px red"));
  expect(at(25, 50)).toEqual([255, 0, 0, 255]);
  expect(at(75, 50)[3]).toBe(0);
});

test("spread grows or shrinks a shadow", async () => {
  const grown = await scene((box) => box.bg("white").shadow("0 0 0 5px red"));
  expect(grown(26, 26)).toEqual([255, 0, 0, 255]);
  expect(grown(24, 50)[3]).toBe(0);
  const shrunk = await scene((box) =>
    box.bg("white").shadow("0 20px 0 -5px red"),
  );
  expect(shrunk(50, 82)).toEqual([255, 0, 0, 255]);
  expect(shrunk(32, 78)[3]).toBe(0);
});

test("spread keeps square corners square and round ones round", async () => {
  const square = await scene((box) => box.bg("white").shadow("0 0 0 9px red"));
  expect(square(22, 22)).toEqual([255, 0, 0, 255]);
  const round = await scene((box) =>
    box.bg("white").rounded(20).shadow("0 0 0 9px red"),
  );
  expect(round(24, 24)[3]).toBe(0);
  expect(round(22, 50)).toEqual([255, 0, 0, 255]);
});

test("a shadow does not show through its box", async () => {
  const see = await scene((box) =>
    box.bg("rgb(255 255 255 / 0%)").shadow("0 0 10px 5px red"),
  );
  expect(see(50, 50)[3]).toBe(0);
  expect(see(28, 50)[3]).toBeGreaterThan(100);
  // Not even without a background.
  const bare = await scene((box) => box.shadow("0 0 0 5px red"));
  expect(bare(50, 50)[3]).toBe(0);
  expect(bare(27, 50)).toEqual([255, 0, 0, 255]);
});

test("inset shadows fall inside the border", async () => {
  const at = await scene((box) =>
    box
      .bg("white")
      .borderWidth(5)
      .borderColor("blue")
      .shadow("inset 0 0 0 5px red"),
  );
  expect(at(32, 50)).toEqual([0, 0, 255, 255]);
  expect(at(37, 50)).toEqual([255, 0, 0, 255]);
  expect(at(50, 50)).toEqual([255, 255, 255, 255]);
  expect(at(28, 50)[3]).toBe(0);
});

test("inset shadows are offset and blurred", async () => {
  const at = await scene((box) =>
    box.bg("white").shadow("inset 10px 0 6px black"),
  );
  expect(at(32, 50)[0]).toBeLessThan(20);
  expect(at(40, 50)[0]).toBeGreaterThan(80);
  expect(at(40, 50)[0]).toBeLessThan(180);
  expect(at(60, 50)).toEqual([255, 255, 255, 255]);
});

test("objects and lists of shadows", async () => {
  const at = await scene((box) =>
    box
      .bg("white")
      .shadow(
        { offsetX: 10, offsetY: 0, color: "red" },
        "-10px 0 blue, 0 10px lime",
      ),
  );
  expect(at(75, 50)).toEqual([255, 0, 0, 255]);
  expect(at(25, 50)).toEqual([0, 0, 255, 255]);
  expect(at(50, 75)).toEqual([0, 255, 0, 255]);
});

test("photos have shadows too", async () => {
  const photo = Photo(qrcode("sone")).size(40).shadow("0 0 0 5px red");
  const at = await pixelsOf(sone(Column(photo).padding(30).size(100)));
  expect(at(27, 50)).toEqual([255, 0, 0, 255]);
});

test("invalid shadows say what is wrong", async () => {
  for (const [value, message] of [
    ["1px", "needs an x and a y offset"],
    ["1px 1px -1px red", "blur cannot be negative"],
    ["1px 1px 1px 1px 1px", "more than four lengths"],
    ["1px 1px red blue", "more than one color"],
    ["1px 1px ruby", 'Invalid color "ruby"'],
  ]) {
    await expect(sone(Column().shadow(value)).png()).rejects.toThrow(message);
  }
});
