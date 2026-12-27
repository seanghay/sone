import { describe, expect, test } from "vitest";
import {
  Column,
  Grid,
  Photo,
  Row,
  type SoneNode,
  sone,
  Text,
} from "../../src/index.ts";

/** Twice as wide as it is high. */
const image = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="red"/></svg>',
);
const photo = () => Photo(image).tag("photo");

type Found = { tag?: string; box: number[]; children?: Found[] };
const find = (node: Found): Found | undefined =>
  node.tag === "photo"
    ? node
    : node.children?.map(find).find((found) => found != null);

/** The size of the photo, and the height of everything. */
async function sizes(node: SoneNode) {
  const { metadata, canvas } = await sone(node).canvasWithMetadata();
  const [, , width, height] = find(metadata as Found)?.box ?? [];
  return [width, height, canvas.height];
}

describe("photos", () => {
  test("have the size of their image, or the one they are given", async () => {
    expect(await sizes(Column(photo()))).toEqual([200, 100, 100]);
    expect(await sizes(Column(photo().size(50, 70)))).toEqual([50, 70, 70]);
  });

  test("keep their shape with only a width or a height", async () => {
    for (const [node, size] of [
      [Column(photo().width(80)), [80, 40, 40]],
      [Column(photo().height(40)), [80, 40, 40]],
      [Column(photo().width(80).height("auto")), [80, 40, 40]],
      [Column(photo().width("100%")).width(400), [400, 200, 200]],
      [Column(photo().width("calc(50% - 20px)")).width(400), [180, 90, 90]],
      [Column(photo().height("50%")).size(400, 120), [120, 60, 120]],
      [Column(photo().width(80).borderWidth(4)), [80, 40, 40]],
      [photo().width(80), [80, 40, 40]],
    ] as const) {
      expect(await sizes(node)).toEqual(size);
    }
  });

  test("are not stretched by the box around them", async () => {
    const tall = () => Column().size(10, 300);
    for (const node of [
      Row(tall(), photo().width("50%")).width(400),
      Row(tall(), photo().width("50%")).alignItems("center").width(400),
      Grid(tall(), photo().width("100%")).columns("1fr 1fr").width(400),
      Grid(tall(), photo().height(100)).columns("1fr 1fr").width(400),
    ]) {
      expect(await sizes(node)).toEqual([200, 100, 300]);
    }
    // Unless they say so.
    const stretched = photo().width(80).alignSelf("stretch");
    expect(await sizes(Row(tall(), stretched))).toEqual([80, 300, 300]);
  });

  test("leave no room when they are smaller than they would be", async () => {
    for (const node of [
      Column(photo().width("100%").maxWidth(100)).width(400),
      Column(photo().width(300).maxWidth("100%")).width(100),
      Column(photo().width(50).minWidth(100)).width(400),
      Row(photo().width(300).shrink(1), Column().width(300)).width(400),
    ]) {
      expect(await sizes(node)).toEqual([100, 50, 50]);
    }
  });

  test("follow .aspectRatio() instead when it is set", async () => {
    const square = () => photo().aspectRatio(1);
    expect(await sizes(Column(square().width(80)))).toEqual([80, 80, 80]);
    expect(await sizes(Column(square()))).toEqual([200, 200, 200]);
  });

  test("keep their shape in columns and in text", async () => {
    const columns = Column(photo().width("100%")).columnCount(2).columnGap(0);
    expect(await sizes(columns.width(400))).toEqual([200, 100, 100]);
    const inline = Text("a ", photo().height(20), " b").size(20);
    expect((await sizes(Column(inline))).slice(0, 2)).toEqual([40, 20]);
    const float = Text(photo().width("50%").float("left"), "a ".repeat(200));
    const sides = await sizes(Column(float.width(300)));
    expect(sides.slice(0, 2)).toEqual([150, 75]);
  });
});
