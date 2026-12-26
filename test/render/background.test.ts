import { expect, test } from "vitest";
import {
  type BackgroundValue,
  Column,
  Noise,
  Photo,
  sone,
} from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const NOTHING = [0, 0, 0, 0];

/** Red on the left and blue on the right, 10 by 5 pixels. */
const flag = async () =>
  Photo(
    await sone(
      Column().size(10, 5).bg("linear-gradient(90deg, red 50%, blue 50%)"),
    ).png(),
  );
const draw = (...layers: BackgroundValue[]) =>
  pixelsOf(
    sone(
      Column()
        .size(100, 40)
        .bg(...layers),
    ),
  );

test("a background has a size, a position and repeats", async () => {
  const image = await flag();
  const at = await draw({ image, size: "20px 10px" });
  expect([at(2, 2), at(17, 2), at(22, 12)]).toEqual([RED, BLUE, RED]);
  const once = await draw({
    image,
    size: "20px 10px",
    position: "right 10px bottom 5px",
    repeat: "no-repeat",
  });
  expect([once(72, 27), once(87, 33)]).toEqual([RED, BLUE]);
  expect([once(68, 27), once(92, 27), once(72, 36)]).toEqual([
    NOTHING,
    NOTHING,
    NOTHING,
  ]);
});

test("contain and cover keep the shape of a photo", async () => {
  const image = await flag();
  const contain = await draw({
    image,
    size: "contain",
    position: "center",
    repeat: "no-repeat",
  });
  // 80 by 40, in the middle of 100.
  expect([contain(5, 20), contain(12, 20), contain(88, 20)]).toEqual([
    NOTHING,
    RED,
    BLUE,
  ]);
  const cover = await draw({ image, size: "cover", position: "center" });
  expect([cover(1, 1), cover(98, 38)]).toEqual([RED, BLUE]);
});

test("space and round only draw whole images", async () => {
  const image = "linear-gradient(red, red)";
  const spaced = await draw({ image, size: 30, repeat: "space no-repeat" });
  expect([spaced(0, 5), spaced(32, 5), spaced(36, 5), spaced(99, 5)]).toEqual([
    RED,
    NOTHING,
    RED,
    RED,
  ]);
  const rounded = await draw({
    image: "linear-gradient(90deg, red 50%, blue 50%)",
    size: "30px 40px",
    repeat: "round",
  });
  expect(rounded(98, 5)).toEqual(BLUE);
});

test("later backgrounds are over earlier ones", async () => {
  const at = await draw("red", {
    image: "linear-gradient(blue, blue)",
    size: 10,
    repeat: "no-repeat",
  });
  expect([at(5, 5), at(15, 5)]).toEqual([BLUE, RED]);
});

test("very many tiles are drawn too", async () => {
  const at = await draw("white", {
    image: "linear-gradient(90deg, red 50%, blue 50%)",
    size: "4px 0.5px",
  });
  expect([at(41, 20), at(43, 20)]).toEqual([RED, BLUE]);
});

test("noise is the same every time, and differs by seed", async () => {
  const grain = (seed: number) =>
    sone(
      Column()
        .size(40)
        .bg("white", Noise({ seed, opacity: 1 })),
    ).raw();
  const [a, again, b] = await Promise.all([grain(1), grain(1), grain(2)]);
  expect(Buffer.compare(a, again)).toBe(0);
  expect(Buffer.compare(a, b)).not.toBe(0);
  expect(new Set(a).size).toBeGreaterThan(20);
});

test("a photo is placed on both axes", async () => {
  const at = await pixelsOf(
    sone(
      (await flag())
        .size(40, 40)
        .scaleType("contain")
        .objectPosition("right", "bottom"),
    ),
  );
  expect([at(5, 10), at(5, 30), at(35, 30)]).toEqual([NOTHING, RED, BLUE]);
  const cropped = await pixelsOf(
    sone((await flag()).size(10, 40).scaleType("cover").objectPosition("100%")),
  );
  expect(cropped(1, 20)).toEqual(BLUE);
});

test("invalid values are errors that name them", async () => {
  const image = "linear-gradient(red, blue)";
  for (const [layer, message] of [
    [{ image, size: "big" }, /size "big"/],
    [{ image, position: "nowhere" }, /"nowhere"/],
    [{ image, repeat: "sometimes" as never }, /repeat "sometimes"/],
    [{ image: "nocolor" }, /nocolor/],
  ] as [BackgroundValue, RegExp][]) {
    await expect(draw(layer)).rejects.toThrow(message);
  }
});
