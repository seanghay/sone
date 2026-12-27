import { expect, test } from "vitest";
import { Column, Row, Text } from "../../src/index.ts";
import type { ColumnNode, SoneNode, TextNode } from "../../src/nodes/index.ts";
import { type Metadata, renderExpanded } from "../fixtures/metadata.ts";

/** Position and size of the root's children, and of the root itself. */
async function layout(root: SoneNode) {
  const { metadata } = await renderExpanded(root);
  const box = ({ x, y, width, height }: Metadata) => [x, y, width, height];
  const node = metadata as Metadata;
  return { root: box(node), items: (node.children as Metadata[]).map(box) };
}

const item = (width = 10, height = 10) => Column().size(width, height);

test("alignItems and alignSelf", async () => {
  const { items } = await layout(
    Row(item(), item().alignSelf("flex-end"))
      .size(100, 50)
      .alignItems("center"),
  );
  expect(items).toEqual([
    [0, 20, 10, 10],
    [10, 40, 10, 10],
  ]);
});

test("only the size of a text is without its padding and border", async () => {
  const sized = (node: ColumnNode | TextNode) =>
    node.width(50).height(30).padding(5).borderWidth(1);
  const { items } = await layout(
    Column(
      sized(Column()),
      sized(Text("a").font("GeistMono")),
      sized(Column(Text("a").font("GeistMono"))),
    ).alignItems("flex-start"),
  );
  expect(items.map(([, , ...size]) => size)).toEqual([
    [50, 30],
    [62, 42],
    [50, 30],
  ]);
});

test("direction, wrapping and justification", async () => {
  const reversed = await layout(
    Row(item(), item())
      .flexDirection("row-reverse")
      .justifyContent("space-between")
      .size(100, 20),
  );
  expect(reversed.items.map(([x]) => x)).toEqual([90, 0]);

  const wrapped = await layout(Row(item(60), item(60)).wrap("wrap").width(100));
  expect(wrapped.items.map(([x, y]) => [x, y])).toEqual([
    [0, 0],
    [0, 10],
  ]);
});

test("absolute position", async () => {
  const { items } = await layout(
    Column(item(10, 20).position("absolute").left(10).top(20)).size(100, 100),
  );
  expect(items).toEqual([[10, 20, 10, 20]]);
});

test("margin, padding and border move content", async () => {
  const { root, items } = await layout(
    Column(item().margin(3)).padding(20).borderWidth(5, 0, 0, 0),
  );
  expect(items).toEqual([[23, 28, 10, 10]]);
  expect(root).toEqual([0, 0, 56, 61]);
});

test("grow and shrink", async () => {
  const grown = await layout(Row(item().grow(2), item().grow(1)).size(80, 10));
  expect(grown.items.map(([, , width]) => width)).toEqual([50, 30]);

  const kept = await layout(
    Row(item(80).shrink(1), item(80).shrink(0)).size(100, 10),
  );
  expect(kept.items.map(([, , width]) => width)).toEqual([20, 80]);
});

test("nothing shrinks unless asked to", async () => {
  const { items } = await layout(Row(item(80), item(80)).size(100, 10));
  expect(items.map(([, , width]) => width)).toEqual([80, 80]);
});

test("display none takes no space", async () => {
  const { root } = await layout(Column(item(), item().display("none")));
  expect(root).toEqual([0, 0, 10, 10]);
});

test("row and column gaps", async () => {
  const { items } = await layout(
    Row(item(), item(), item()).wrap("wrap").width(40).rowGap(20).columnGap(15),
  );
  expect(items.map(([x, y]) => [x, y])).toEqual([
    [0, 0],
    [25, 0],
    [0, 30],
  ]);
});

test("percentages refer to the parent", async () => {
  const { items } = await layout(
    Column(Column().width("50%").height(10).marginLeft("10%")).size(200, 50),
  );
  expect(items).toEqual([[20, 0, 100, 10]]);
});
