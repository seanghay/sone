/** Laying out text through the public API and reading back its lines. */

import { Column, renderWithMetadata, Text } from "../../src/index.ts";
import type { SpanNode, TextNode, TextProps } from "../../src/nodes/index.ts";
import type {
  SoneMetadata,
  SoneParagraphBlock,
} from "../../src/render/metadata.ts";

type Content = Array<string | SpanNode>;

const blocksOf = (metadata: SoneMetadata): SoneParagraphBlock[] => {
  const { blocks } = metadata.props as TextProps;
  if (blocks == null) throw new Error("Expected paragraph blocks");
  return blocks;
};

/** Paragraphs of a text node placed in a box `width` wide, if it is finite. */
export async function layoutText(
  children: Content,
  width: number,
  props: Partial<TextProps> = {},
): Promise<SoneParagraphBlock[]> {
  const text = Text(...children);
  Object.assign(text.props, props);
  if (!Number.isFinite(width)) {
    const { metadata } = await renderWithMetadata(text);
    return blocksOf(metadata as SoneMetadata);
  }
  const { metadata } = await renderWithMetadata(Column(text).width(width));
  return blocksOf((metadata as SoneMetadata).children[0] as SoneMetadata);
}

/** Paragraphs of a text node that is itself `width` wide. */
export async function layoutNode(
  node: TextNode,
  width: number,
): Promise<SoneParagraphBlock[]> {
  const { metadata } = await renderWithMetadata(node.width(width));
  return blocksOf(metadata as SoneMetadata);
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
