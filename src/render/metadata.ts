/**
 * Where every node and piece of text ended up.
 *
 * It is plain data that repeats nothing, so it stays small as JSON. Boxes and
 * text are lists instead of objects, and what is empty, zero or a default is
 * left out.
 */

import type { NativeDocument } from "../engine/types.ts";
import type {
  ColumnProps,
  GridProps,
  LayoutProps,
  PathProps,
  PhotoProps,
  SpanNode,
  SpanProps,
  TableCellProps,
  TableProps,
  TextProps,
} from "../nodes/index.ts";
import { type CompiledNode, DEFAULT_TEXT_PROPS } from "./compile.ts";
import type { SerializedDocument } from "./serialize.ts";

/** Pixels from the top left corner of the canvas. */
export type SoneMetadataBox = [
  x: number,
  y: number,
  width: number,
  height: number,
];

/** What a point `(x, y)` becomes: `(a * x + c * y + e, b * x + d * y + f)`. */
export type SoneMetadataTransform = [
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
];

/** In the order CSS has them. */
export type SoneMetadataSides = [
  top: number,
  right: number,
  bottom: number,
  left: number,
];

/**
 * Text in one style on one line.
 *
 * The baseline is at `y + ascent`. `style` is an index into the root's
 * `styles`; without one, or at -1, the text has the style of its node. A gap
 * left by a tab stop has empty text, and `leader` is what fills it.
 */
export type SoneMetadataSegment = [
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  ascent: number,
  style?: number,
  leader?: string,
];

/**
 * `width` is without justification, which divides what is left of the
 * paragraph's width over this many `spaces`, or if there are any over the `gaps`
 * between letters. `baseline` is from the line's top.
 */
export type SoneMetadataLine = [
  segments: SoneMetadataSegment[],
  width: number,
  height: number,
  baseline: number,
  spaces?: number,
  gaps?: number,
];

/** Text up to a newline. The direction is only there for `rtl`. */
export type SoneMetadataParagraph = [
  lines: SoneMetadataLine[],
  width: number,
  height: number,
  direction?: "rtl",
];

/**
 * A box that is divided over columns or their pages is there once for each part.
 */
export interface SoneMetadataNode {
  type: CompiledNode["type"];
  tag?: string;
  box: SoneMetadataBox;
  margin?: SoneMetadataSides;
  padding?: SoneMetadataSides;
  /**
   * The right and bottom position as Yoga computes them. The left and top ones
   * are the distance between this box and its parent's.
   */
  end?: [right: number, bottom: number];
  /**
   * The matrix `[a, b, c, d, e, f]` that the node and what is inside it are
   * drawn through, as in CSS `matrix()` but from the top left corner of the
   * canvas. Boxes and text are where layout put them, before any transform.
   */
  transform?: SoneMetadataTransform;
  /**
   * What was set on the node, and for text also what it inherits. For text,
   * props equal to `TEXT_DEFAULTS` are left out.
   */
  props?:
    | LayoutProps
    | ColumnProps
    | GridProps
    | PhotoProps
    | TextProps
    | PathProps
    | TableProps
    | TableCellProps;
  children?: SoneMetadataNode[];
  /**
   * The text as it was given, except for `textTransform` and
   * `whiteSpaceCollapse`: strings, and spans with their style. A box is `"\ufffc"` here and in `paragraphs`, and is in
   * `children` if it is not cut off.
   */
  text?: Array<string | [text: string, style: number]>;
  /** The text as it was laid out. */
  paragraphs?: SoneMetadataParagraph[];
}

/** The root node, with the styles of all spans. */
export interface SoneMetadata extends SoneMetadataNode {
  /** Props equal to `TEXT_DEFAULTS` are left out, whatever the node has. */
  styles?: SpanProps[];
}

/** What text props are when metadata does not have them. */
export const TEXT_DEFAULTS = {
  flexShrink: 1,
  ...DEFAULT_TEXT_PROPS,
} as const satisfies TextProps;

/** Node types whose children are part of the metadata. */
const CONTAINERS = new Set<CompiledNode["type"]>([
  "column",
  "grid",
  "row",
  "table",
  "table-row",
  "table-cell",
]);

/** What `metadata.rs` writes. */
type Geometry = Pick<
  SoneMetadataNode,
  "box" | "margin" | "padding" | "end" | "transform" | "paragraphs"
> & {
  id: number;
  children?: Geometry[];
  /** What autofit made of these. */
  size?: number;
  textScale?: number;
};

function isDefault(key: string, value: unknown): boolean {
  const usual = (TEXT_DEFAULTS as Record<string, unknown>)[key];
  if (!Array.isArray(value) || !Array.isArray(usual)) return value === usual;
  return value.length === usual.length && value.every((v, i) => v === usual[i]);
}

/** The props that say something. */
function essential<T extends object>(props: T, isText: boolean): T {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (value == null || Number.isNaN(value)) continue;
    if (isText && isDefault(key, value)) continue;
    out[key] = value;
  }
  return out as T;
}

export async function createMetadata(
  document: NativeDocument,
  root: CompiledNode,
  { styles, spans }: Pick<SerializedDocument, "styles" | "spans">,
): Promise<SoneMetadata> {
  const nodes = new Map<number, CompiledNode>();
  const collect = (node: CompiledNode) => {
    nodes.set(node.id, node);
    for (const child of node.children) {
      if (typeof child === "object" && child.type !== "span") {
        collect(child as CompiledNode);
      }
    }
  };
  collect(root);

  const describe = (geometry: Geometry): SoneMetadataNode => {
    const { id, children, paragraphs, size, textScale, ...place } = geometry;
    const node = nodes.get(id) as CompiledNode;
    const isText = node.type === "text";
    const {
      tag,
      clipScale: _,
      ...props
    } = essential(
      size == null ? node.props : { ...node.props, size, textScale },
      isText,
    ) as TextProps & { clipScale?: number };

    const out: SoneMetadataNode = {
      type: node.type,
      ...(tag != null && { tag }),
      ...place,
    };
    if (Object.keys(props).length > 0) out.props = props;
    if (isText) {
      out.text = node.children.map((child) => {
        if (typeof child === "string") return child;
        if (child.type !== "span") return "\ufffc";
        const span = child as SpanNode;
        return [span.children, spans.get(span) as number];
      });
      if (paragraphs != null) out.paragraphs = paragraphs;
    }
    if (children != null && (isText || CONTAINERS.has(node.type))) {
      out.children = children.map(describe);
    }
    return out;
  };

  const out: SoneMetadata = describe(JSON.parse(await document.metadata()));
  if (styles.length > 0) {
    out.styles = styles.map((style) => essential(style, true));
  }
  return out;
}
