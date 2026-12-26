/**
 * Metadata with everything spelled out again: every side, size and prop by
 * name. Tests are easier to read that way, and it shows that nothing is lost.
 */

import type {
  SoneMetadata,
  SoneMetadataLine,
  SoneMetadataNode,
  SoneMetadataSides,
  SpanProps,
  TextProps,
} from "../../src/index.ts";
import {
  renderWithMetadata as render,
  TEXT_DEFAULTS,
} from "../../src/index.ts";

export interface Sides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Segment {
  text: string;
  props: SpanProps;
  /** Without what justification adds. */
  width: number;
  height: number;
  ascent: number;
  descent: number;
  run: Rect;
  isTab: boolean;
  tabLeader?: string;
}

export interface Line {
  baseline: number;
  width: number;
  height: number;
  spacesCount: number;
  segments: Segment[];
}

export interface Paragraph {
  width: number;
  height: number;
  baseDir: "ltr" | "rtl";
  lines: Line[];
}

export interface Block {
  paragraph: Paragraph;
}

export interface Metadata extends Rect {
  type: string;
  tag?: string;
  // biome-ignore lint/suspicious/noExplicitAny: depends on the node type
  props: Record<string, any> & { blocks?: Block[] };
  position: Sides;
  margin: Sides;
  padding: Sides;
  children: Metadata[];
  text?: Array<string | { children: string; props: SpanProps }>;
}

const sides = ([top, right, bottom, left]: SoneMetadataSides = [0, 0, 0, 0]) =>
  ({ top, right, bottom, left }) satisfies Sides;

export function expand({ styles = [], ...root }: SoneMetadata): Metadata {
  const styled = (index: number): SpanProps => ({
    ...TEXT_DEFAULTS,
    ...styles[index],
  });

  const node = (item: SoneMetadataNode, parent = item): Metadata => {
    const [x, y, width, height] = item.box;
    const [right, bottom] = item.end ?? [0, 0];
    const isText = item.type === "text";
    const props = {
      ...(isText && TEXT_DEFAULTS),
      ...item.props,
      ...(item.tag != null && { tag: item.tag }),
    };

    const line = (
      [segments, width, height, baseline, spacesCount = 0]: SoneMetadataLine,
      available: number,
    ): Line => {
      const justified =
        (props as TextProps).align === "justify" &&
        spacesCount > 0 &&
        available > width;
      const stretch = justified ? (available - width) / spacesCount : 0;
      return {
        baseline,
        width,
        height,
        spacesCount,
        segments: segments.map(
          ([text, x, y, width, height, ascent, style = -1, tabLeader]) => ({
            text,
            props: style < 0 ? props : styled(style),
            width: width - stretch * (text.split(" ").length - 1),
            height,
            ascent,
            descent: height - ascent,
            run: { x, y, width, height },
            isTab: text === "",
            tabLeader,
          }),
        ),
      };
    };

    return {
      type: item.type,
      tag: item.tag,
      x,
      y,
      width,
      height,
      position: {
        top: y - parent.box[1],
        right,
        bottom,
        left: x - parent.box[0],
      },
      margin: sides(item.margin),
      padding: sides(item.padding),
      props: {
        ...props,
        blocks: item.paragraphs?.map(
          ([lines, width, height, direction]): Block => ({
            paragraph: {
              width,
              height,
              baseDir: direction ?? "ltr",
              lines: lines.map((item) => line(item, width)),
            },
          }),
        ),
      },
      children: (item.children ?? []).map((child) => node(child, item)),
      text: item.text?.map((part) =>
        typeof part === "string"
          ? part
          : { children: part[0], props: styled(part[1]) },
      ),
    };
  };
  return node(root);
}

/** As `renderWithMetadata()` does, with the metadata expanded. */
export async function renderWithMetadata(...args: Parameters<typeof render>) {
  const { canvas, metadata } = await render(...args);
  return { canvas, metadata: expand(metadata) };
}
