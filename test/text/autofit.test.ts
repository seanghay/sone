import { expect, test } from "vitest";
import { renderWithMetadata, Text, type TextNode } from "../../src/index.ts";
import type { TextProps } from "../../src/nodes/index.ts";

const LONG = "The quick brown fox jumps over the lazy dog again and again";

async function render(node: TextNode) {
  const { metadata } = await renderWithMetadata(node.font("GeistMono"));
  const { size, blocks } = metadata.props as Required<TextProps>;
  const lines = blocks.flatMap(({ paragraph }) =>
    paragraph.lines.map((line) => line.segments.map((s) => s.text).join("")),
  );
  return { size, lines, width: metadata.width };
}

const oneLine = (text: string) => Text(text).size(20).nowrap().width(200);

test("a maximum stops text from growing past it", async () => {
  expect((await render(oneLine("Hi").autofit())).size).toBeGreaterThan(100);
  expect((await render(oneLine("Hi").autofit().maxSize(48))).size).toBe(48);
  expect((await render(oneLine("Hi").autofit().maxSize(48.5))).size).toBe(48.5);
});

test("a minimum stops text from shrinking past it", async () => {
  expect((await render(oneLine(LONG).autofit())).size).toBeLessThan(12);
  expect((await render(oneLine(LONG).autofit().minSize(12))).size).toBe(12);
});

test("bounds that are not reached change nothing", async () => {
  const free = await render(oneLine(LONG).autofit());
  const bound = await render(oneLine(LONG).autofit().minSize(2).maxSize(100));
  expect(bound).toEqual(free);
});

test("bounds apply to a height too", async () => {
  const box = (text: string) => Text(text).size(20).width(200).height(60);
  expect((await render(box("Hi").autofit().maxSize(30))).size).toBe(30);
  expect((await render(box(LONG.repeat(5)).autofit().minSize(14))).size).toBe(
    14,
  );
});

test("bounds apply when there is no box to fill", async () => {
  expect((await render(Text("Hi").size(20).autofit().maxSize(12))).size).toBe(
    12,
  );
  expect((await render(Text("Hi").size(8).autofit().minSize(12))).size).toBe(
    12,
  );
});

test("the minimum wins over a smaller maximum", async () => {
  const { size } = await render(
    oneLine("Hi").autofit().minSize(30).maxSize(10),
  );
  expect(size).toBe(30);
});

test("text is cut only once it is at the minimum size", async () => {
  const cut = (min: number) =>
    render(oneLine(LONG).textOverflow("ellipsis").autofit().minSize(min));

  const atMinimum = await cut(12);
  expect(atMinimum.size).toBe(12);
  expect(atMinimum.lines[0]).toMatch(/^The quick.+…$/);

  expect((await cut(2)).lines).toEqual([LONG]);
});

test("autofit with an ellipsis fits the whole text without a minimum", async () => {
  const { size, lines } = await render(
    oneLine(LONG).textOverflow("ellipsis").autofit(),
  );
  expect(lines).toEqual([LONG]);
  expect(size).toBeLessThan(12);
});

test("autofit(false) turns it off", async () => {
  expect((await render(oneLine(LONG).autofit(false))).size).toBe(20);
});
