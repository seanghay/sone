import { expect, test } from "vitest";
import {
  Column,
  renderPages,
  renderWithMetadata,
  type SoneNode,
  Text,
  TextDefault,
} from "../../src/index.ts";
import type { TextProps } from "../../src/nodes/index.ts";

const text = (content: string) =>
  Text(content).font("GeistMono").size(20).lineHeight(1);

async function layout(node: SoneNode) {
  const { metadata } = await renderWithMetadata(node);
  const { blocks } = metadata.props as Required<TextProps>;
  const tops = blocks.flatMap(({ paragraph }) =>
    paragraph.lines.flatMap((line) => line.segments.map((s) => s.run!.y)),
  );
  return {
    width: metadata.width,
    height: metadata.height,
    gaps: tops.slice(1).map((top, i) => Math.round(top - tops[i])),
  };
}

test("is added between paragraphs only", async () => {
  expect((await layout(text("One\nTwo\nThree"))).height).toBe(60);
  const spaced = await layout(text("One\nTwo\nThree").paragraphSpacing(10));
  expect(spaced.height).toBe(80);
  expect(spaced.gaps).toEqual([30, 30]);
  expect((await layout(text("One").paragraphSpacing(10))).height).toBe(20);
});

test("leaves lines within a paragraph alone", async () => {
  const { height, gaps } = await layout(
    text("AAAA AAAA\nBBBB").width(60).paragraphSpacing(10),
  );
  expect(gaps).toEqual([20, 30]);
  expect(height).toBe(70);
});

test("counts a blank line once", async () => {
  const one = await layout(text("One\nTwo").paragraphSpacing(10));
  const two = await layout(text("One\n\nTwo").paragraphSpacing(10));
  const around = await layout(text("\nOne\nTwo\n").paragraphSpacing(10));
  expect(two).toEqual(one);
  expect(around.height).toBe(one.height);
});

test("comes from TextDefault", async () => {
  const { height } = await layout(
    TextDefault(text("One\nTwo")).paragraphSpacing(10),
  );
  expect(height).toBe(50);
});

test("turns with the text", async () => {
  const { width } = await layout(
    text("One\nTwo").paragraphSpacing(10).orientation(90),
  );
  expect(width).toBe(50);
});

test("is part of the height autofit fills", async () => {
  const size = async (spacing: number) => {
    const { metadata } = await renderWithMetadata(
      text("One\nTwo")
        .width(400)
        .height(100)
        .paragraphSpacing(spacing)
        .autofit(),
    );
    return (metadata.props as TextProps).size;
  };
  expect(await size(0)).toBe(50);
  expect(await size(40)).toBe(30);
});

test("moves page breaks", async () => {
  const pages = (spacing: number) =>
    renderPages(Column(text("A\nB\nC\nD").paragraphSpacing(spacing)), {
      pageHeight: 80,
    });
  expect(await pages(0)).toHaveLength(1);
  expect(await pages(10)).toHaveLength(2);
  // The space itself crosses the end of the page.
  expect(await pages(70)).toHaveLength(4);
});
