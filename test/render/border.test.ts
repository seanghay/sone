import { expect, test } from "vitest";
import { Column, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const NOTHING = [0, 0, 0, 0];

test("each side has its own color, and corners are divided", async () => {
  const at = await pixelsOf(
    sone(
      Column().size(60, 40).borderWidth(10).borderColor("red", "blue", "lime"),
    ),
  );
  expect(at(30, 2)).toEqual(RED);
  expect(at(57, 20)).toEqual(BLUE);
  expect(at(30, 37)).toEqual([0, 255, 0, 255]);
  // The left one is as the right one.
  expect(at(2, 20)).toEqual(BLUE);
  expect(at(30, 20)).toEqual(NOTHING);
  expect(at(54, 2)).toEqual(RED);
  expect(at(57, 6)).toEqual(BLUE);
});

test("one color replaces those of the sides", async () => {
  const at = await pixelsOf(
    sone(
      Column()
        .size(40)
        .borderWidth(4)
        .borderColor("red", "blue")
        .borderColor("lime"),
    ),
  );
  expect(at(1, 20)).toEqual([0, 255, 0, 255]);
  expect(at(20, 1)).toEqual([0, 255, 0, 255]);
});

test("a border on one side stays inside the box", async () => {
  const at = await pixelsOf(
    sone(
      Column(
        Column().size(40).borderWidth(0, 0, 0, 6).borderColor("red"),
      ).padding(10),
    ),
  );
  expect(at(9, 30)).toEqual(NOTHING);
  expect(at(10, 10)).toEqual(RED);
  expect(at(15, 49)).toEqual(RED);
  expect(at(16, 30)).toEqual(NOTHING);
});

test("a border of unequal widths follows rounded corners", async () => {
  const at = await pixelsOf(
    sone(
      Column().size(80).rounded(40).borderWidth(4, 20, 4, 4).borderColor("red"),
    ),
  );
  expect(at(2, 2)).toEqual(NOTHING);
  expect(at(65, 40)).toEqual(RED);
  expect(at(55, 40)).toEqual(NOTHING);
  expect(at(10, 40)).toEqual(NOTHING);
});

test("a side without a style takes no space", async () => {
  const at = await pixelsOf(
    sone(
      Column(Column().size(10).bg("blue"))
        .borderWidth(8)
        .borderStyle("none", "solid", "solid", "none")
        .borderColor("red"),
    ),
  );
  expect(at(0, 0)).toEqual(BLUE);
  expect(at(12, 5)).toEqual(RED);
});

test("dashes, dots and double lines leave gaps", async () => {
  const along = async (style: "dashed" | "dotted" | "double") => {
    const at = await pixelsOf(
      sone(
        Column()
          .size(100, 40)
          .borderWidth(6)
          .borderStyle(style)
          .borderColor("red"),
      ),
    );
    return {
      top: Array.from({ length: 100 }, (_, x) => at(x, 3)[3] > 128),
      down: Array.from({ length: 6 }, (_, y) => at(50, y)[3] > 128),
    };
  };
  const changes = (line: boolean[]) =>
    line.filter((on, i) => i > 0 && on !== line[i - 1]).length;
  const dashed = await along("dashed");
  const dotted = await along("dotted");
  // The line begins and ends with a dash.
  expect([dashed.top[0], dashed.top[99]]).toEqual([true, true]);
  expect(changes(dashed.top)).toBeGreaterThan(6);
  expect(changes(dotted.top)).toBeGreaterThan(changes(dashed.top));
  const double = await along("double");
  expect(double.down).toEqual([true, true, false, false, true, true]);
});

test("an outline is outside and takes no space", async () => {
  const rendering = sone(
    Column(
      Column().size(20).bg("blue").outline(4, "solid", "red").outlineOffset(3),
    ).padding(10),
  );
  const canvas = await rendering.canvas();
  expect([canvas.width, canvas.height]).toEqual([40, 40]);
  canvas.delete();
  const at = await pixelsOf(rendering);
  expect(at(20, 4)).toEqual(RED);
  expect(at(20, 8)).toEqual(NOTHING);
  expect(at(20, 11)).toEqual(BLUE);
});

test("unknown styles are errors", async () => {
  const wavy = Column()
    .size(9)
    .borderStyle("wavy" as never);
  await expect(sone(wavy).png()).rejects.toThrow(/border style "wavy"/);
  const outlined = Column()
    .size(9)
    .outline(1, "ridge" as never);
  await expect(sone(outlined).png()).rejects.toThrow(/outline style "ridge"/);
});
