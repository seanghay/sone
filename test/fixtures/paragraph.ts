/** Laying out text through the public API and reading back its lines. */

import { Column, Text } from "../../src/index.ts";
import type { SpanNode, TextNode, TextProps } from "../../src/nodes/index.ts";
import { type Block, type Metadata, renderWithMetadata } from "./metadata.ts";

type Content = Array<string | SpanNode>;

const blocksOf = (metadata: Metadata): Block[] => {
  const { blocks } = metadata.props;
  if (blocks == null) throw new Error("Expected paragraph blocks");
  return blocks;
};

/** Paragraphs of a text node placed in a box `width` wide, if it is finite. */
export async function layoutText(
  children: Content,
  width: number,
  props: Partial<TextProps> = {},
): Promise<Block[]> {
  const text = Text(...children);
  Object.assign(text.props, props);
  if (!Number.isFinite(width)) {
    const { metadata } = await renderWithMetadata(text);
    return blocksOf(metadata);
  }
  const { metadata } = await renderWithMetadata(Column(text).width(width));
  return blocksOf(metadata.children[0]);
}

/** Paragraphs of a text node that is itself `width` wide. */
export async function layoutNode(
  node: TextNode,
  width: number,
): Promise<Block[]> {
  const { metadata } = await renderWithMetadata(node.width(width));
  return blocksOf(metadata);
}

/** Width of unwrapped text, trailing spaces included. */
export async function measureText(
  text: string,
  props: Partial<TextProps> = {},
): Promise<{ width: number }> {
  // The mark keeps trailing spaces from being trimmed.
  const width = async (value: string) =>
    (await layoutText([value], Number.NaN, props))[0].paragraph.lines[0].width;
  return { width: (await width(`${text}|`)) - (await width("|")) };
}
