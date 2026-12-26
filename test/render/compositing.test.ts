import { afterEach, expect, test, vi } from "vitest";
import { Column, Path, Photo, Row, sone, Text } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const BLACK = [0, 0, 0, 255];
const NOTHING = [0, 0, 0, 0];

const box = (color = "red") => Column().size(40).bg(color);
const over = (...boxes: ReturnType<typeof box>[]) =>
  Column(...boxes.map((box) => box.position("absolute").top(0).left(0))).size(
    40,
  );

afterEach(() => {
  vi.restoreAllMocks();
});

test("zIndex decides what is on top, ties keep their order", async () => {
  const top = async (...boxes: ReturnType<typeof box>[]) =>
    (await pixelsOf(sone(over(...boxes))))(20, 20);
  expect(await top(box("red"), box("blue"))).toEqual(BLUE);
  expect(await top(box("red").zIndex(1), box("blue"))).toEqual(RED);
  expect(await top(box("red"), box("blue").zIndex(-1))).toEqual(RED);
  expect(await top(box("red").zIndex(2), box("blue").zIndex(2))).toEqual(BLUE);
});

test("zIndex does not change the layout", async () => {
  const at = await pixelsOf(sone(Row(box("red").zIndex(5), box("blue"))));
  expect([at(20, 20), at(60, 20)]).toEqual([RED, BLUE]);
});

test("blend modes mix with what is behind", async () => {
  const mix = async (
    mode: Parameters<ReturnType<typeof box>["blendMode"]>[0],
  ) =>
    (await pixelsOf(sone(Column(box("blue").blendMode(mode)).bg("red"))))(
      20,
      20,
    );
  expect(await mix("normal")).toEqual(BLUE);
  expect(await mix("multiply")).toEqual(BLACK);
  expect(await mix("screen")).toEqual([255, 0, 255, 255]);
  expect(await mix("plus-lighter")).toEqual([255, 0, 255, 255]);
});

test("a group keeps blend modes inside", async () => {
  const inside = async (
    change: (group: ReturnType<typeof Column>) => unknown,
  ) => {
    const group = Column(box("blue").blendMode("multiply"));
    change(group);
    return (await pixelsOf(sone(Column(group).bg("red"))))(20, 20);
  };
  expect(await inside(() => {})).toEqual(BLACK);
  expect(await inside((group) => group.isolate())).toEqual(BLUE);
  // As in CSS, these make a group as well.
  expect(await inside((group) => group.zIndex(1))).toEqual(BLUE);
  expect(await inside((group) => group.scale(1))).toEqual(BLUE);
  expect(await inside((group) => group.clipPath("inset(0)"))).toEqual(BLUE);
});

test("any node can be clipped", async () => {
  for (const shape of [
    "circle(15px)",
    "ellipse(15px 15px at center)",
    "inset(5px round 15px)",
    "polygon(50% 0, 100% 100%, 0 100%)",
    "M20 0L40 40H0Z",
  ]) {
    const at = await pixelsOf(sone(box().clipPath(shape)));
    expect(at(20, 20), shape).toEqual(RED);
    expect(at(1, 1), shape).toEqual(NOTHING);
  }
  await expect(sone(box().clipPath("star(5)")).png()).rejects.toThrow(
    /clip path "star\(5\)"/,
  );
});

test("a mask hides by opacity or by brightness", async () => {
  const half = await pixelsOf(
    sone(box().mask("linear-gradient(90deg, black 50%, transparent 50%)")),
  );
  expect([half(10, 20), half(30, 20)]).toEqual([RED, NOTHING]);
  const bright = await pixelsOf(
    sone(
      box()
        .mask("linear-gradient(90deg, black 50%, white 50%)")
        .maskMode("luminance"),
    ),
  );
  expect([bright(10, 20), bright(30, 20)]).toEqual([NOTHING, RED]);
  const photo = Photo(await sone(Row(Column().size(5), box().size(5))).png());
  const placed = await pixelsOf(sone(box().mask({ image: photo, size: 20 })));
  expect([placed(5, 5), placed(15, 5), placed(35, 5)]).toEqual([
    NOTHING,
    RED,
    RED,
  ]);
});

test("a backdrop filter changes only what is behind the box", async () => {
  const at = await pixelsOf(
    sone(
      Column(Column().size(20).backdropFilter("invert(1)"))
        .size(40)
        .padding(10)
        .bg("red"),
    ),
  );
  expect([at(5, 5), at(20, 20)]).toEqual([RED, [0, 255, 255, 255]]);
});

test("transforms keep their origin in place", async () => {
  const at = await pixelsOf(
    sone(Column(box().scale(0.5).transformOrigin("right", "bottom"))),
  );
  expect([at(10, 10), at(30, 30)]).toEqual([NOTHING, RED]);
  const leaning = await pixelsOf(
    sone(Column(box().skew(45).transformOrigin(0, 0)).width(100)),
  );
  expect([leaning(5, 30), leaning(60, 30)]).toEqual([NOTHING, RED]);
});

test("path effects change the line", async () => {
  const square = () => Path("M10 10H90V90H10Z").stroke("red").strokeWidth(4);
  const plain = await pixelsOf(sone(Column(square().fill("blue"))));
  expect(plain(0, 0)).toEqual(RED);
  const trimmed = await pixelsOf(
    sone(Column(square().fill("blue").trim(0, 0.25))),
  );
  // The top is drawn and the bottom is not, but the fill is whole.
  expect(trimmed(40, 0)).toEqual(RED);
  expect(trimmed(40, 79)).toEqual(BLUE);
  const round = await pixelsOf(
    sone(Column(square().fill("blue").roundCorners(30))),
  );
  expect(round(0, 0)).toEqual(NOTHING);
  const rough = (seed: number) =>
    sone(Column(square().roughen(3, 6, seed))).raw();
  const [a, again, b] = await Promise.all([rough(1), rough(1), rough(2)]);
  expect(Buffer.compare(a, again)).toBe(0);
  expect(Buffer.compare(a, b)).not.toBe(0);
});

const svgOf = async (node: Parameters<typeof sone>[0]) =>
  Buffer.from(await sone(node).svg()).toString();

test("effects are elements in an SVG", async () => {
  const svg = await svgOf(
    Column(
      box().opacity(0.5),
      box().blendMode("multiply"),
      box().blur(3).rotate(5),
      box().mask("linear-gradient(black, transparent)"),
      box().shadow("0 2px 4px black"),
    ).bg("white"),
  );
  expect(svg).toContain('<g opacity="0.5">');
  expect(svg).toContain("mix-blend-mode:multiply");
  expect(svg).toContain('mask-type:alpha"');
  expect(svg.match(/<feGaussianBlur stdDeviation="3 3"/g)).toHaveLength(1);
  expect(svg.match(/<feGaussianBlur stdDeviation="2 2"/g)).toHaveLength(1);
  expect(svg).not.toContain("<image");
  // Nothing is left of what they are made from.
  expect(svg).not.toMatch(/sone:|7\.296/);
  const count = (element: string) => svg.split(element).length - 1;
  expect(count("<g ")).toBe(count("</g>"));
  expect(count("<mask ")).toBe(count("</mask>"));
});

test("effects inside shapes are in an SVG too", async () => {
  // Skia knows the clip better than Sone does when it writes the file.
  const svg = await svgOf(
    Column(
      Column(box().grayscale(1).blur(2))
        .clipPath("polygon(50% 0, 100% 100%, 0 100%)")
        .rotate(60),
    ).rotate(15),
  );
  expect(svg).toContain("<feColorMatrix");
  expect(svg).toContain("<feGaussianBlur");
});

test("text that looks like a mark stays text", async () => {
  const text = '<a xlink:href="sone:0001:2f67"> stroke-miterlimit="7.296';
  const svg = await svgOf(
    Column(Text(text).font("GeistMono").size(10)).opacity(0.5),
  );
  const count = (element: string) => svg.split(element).length - 1;
  expect(count("<g ")).toBe(count("</g>"));
});

test("a canvas can be exported as any format after it is drawn", async () => {
  const canvas = await sone(Column(box().opacity(0.5))).canvas();
  expect(Buffer.from(canvas.toBuffer("svg")).toString()).toContain(
    'opacity="0.5"',
  );
  expect(canvas.toBuffer("png").length).toBeGreaterThan(50);
  canvas.delete();
});

test("warns about what a format cannot show", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const node = () => Column(box("transparent").backdropFilter("blur(2px)"));
  await sone(node()).png();
  expect(warn).not.toHaveBeenCalled();
  await sone(node()).pdf();
  await sone(node()).svg();
  await sone(node()).svg();
  expect(warn.mock.calls.map(([message]) => message)).toEqual([
    expect.stringMatching(/PDF .*\.backdropFilter\(\)/),
    expect.stringMatching(/SVG .*\.backdropFilter\(\)/),
  ]);
});
