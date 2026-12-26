/**
 * Text, spans and inherited text properties.
 */
import type { GradientNode } from "../css/gradient.ts";
import type { CssShadowProperties } from "../css/shadow.ts";
import type { SoneParagraphBlock } from "../render/metadata.ts";
import type { SoneNode } from "./index.ts";
import {
  type ColorValue,
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";
import type { PhotoNode } from "./photo.ts";

/**
 * Font family - system fonts or custom font names
 */
export type FontValue = "sans-serif" | "serif" | "monospace" | (string & {});

/**
 * Text styling properties for spans and text
 */
export interface SpanProps {
  /** Debug identifier for development */
  tag?: string;
  /** font size in pixels */
  size?: number;
  /** text color or gradient */
  color?: ColorValue | GradientNode[];
  /** font family stack @example ["Arial", "sans-serif"] */
  font?: FontValue[];
  style?: "normal" | "italic" | "oblique";
  /** font weight @example 100-900 or "bold" */
  weight?: "normal" | "bold" | "lighter" | "bolder" | (string & {}) | number;
  /** spacing between characters */
  /** pixels, or relative to the font size such as `"-0.02em"` */
  letterSpacing?: number | `${number}em`;
  /** spacing between words */
  wordSpacing?: number;
  /** text shadows */
  dropShadows?: Array<CssShadowProperties | string>;
  /** text outline color */
  strokeColor?: ColorValue;
  /** text outline width */
  strokeWidth?: number;

  /** vertical offset for baseline adjustment */
  /** horizontal scale of the letters: 0.8 makes them 20% narrower */
  textScale?: number;
  /** variable font axes by their four-letter tag, such as `{ wdth: 80 }` */
  fontVariations?: Record<string, number>;

  offsetY?: number;

  /**
   * Text rendering direction for this span.
   * Overrides the paragraph-level baseDir for this specific span.
   * Use "rtl" for RTL scripts (Arabic, Hebrew) embedded in LTR text,
   * or "ltr" for LTR text embedded in RTL paragraphs.
   */
  textDir?: "ltr" | "rtl";

  /** underline thickness */
  underline?: number;
  underlineColor?: ColorValue | null;

  /** strikethrough thickness */
  lineThrough?: number;
  lineThroughColor?: ColorValue | null;

  /** overline thickness */
  overline?: number;
  overlineColor?: ColorValue | null;

  /** background highlight */
  highlightColor?: ColorValue | null;
}

/**
 * Text block properties extending span properties
 */
export interface TextProps extends SpanProps, LayoutProps {
  /** prevent text wrapping */
  nowrap?: boolean;
  /** clamp visible lines before drawing */
  maxLines?: number;
  /** line breaking algorithm used for wrapped text */
  lineBreak?: "greedy" | "knuth-plass";
  /** overflow treatment for truncated text */
  textOverflow?: "clip" | "ellipsis";
  /** line height multiplier @example 1.5 = 150% */
  lineHeight?: number;
  /** space between paragraphs, which newlines separate, in pixels */
  paragraphSpacing?: number;
  /** first line indent in pixels */
  indentSize?: number;
  /** subsequent lines indent */
  hangingIndentSize?: number;
  /** tab stop positions in pixels, relative to the text content left edge */
  tabStops?: number[];
  /** character used to fill tab stop gaps, e.g. "." for dot leader (MS Word style) */
  tabLeader?: string;
  /** text alignment */
  align?: "left" | "right" | "center" | "justify";

  /**
   * Text wrap mode.
   * - "wrap": default line-breaking (greedy or knuth-plass)
   * - "balance": balance line lengths so all lines are roughly equal width
   */
  textWrap?: "wrap" | "balance";

  /** scale the font to fill the box: its width with `nowrap`, else its height */
  autofit?: boolean;
  /** smallest font size `autofit` may choose, in pixels */
  minSize?: number;
  /** largest font size `autofit` may choose, in pixels */
  maxSize?: number;
  /** how narrow `autofit` may make the letters before it shrinks the font */
  minTextScale?: number;

  /**
   * Base paragraph direction for bidirectional text rendering.
   * - "ltr": left-to-right (default)
   * - "rtl": right-to-left (Arabic, Hebrew, etc.)
   * - "auto": auto-detect from the first strong directional character
   *
   * When set to "rtl" or resolved "rtl" via "auto", text segments are
   * rendered from right to left and the default alignment becomes "right".
   */
  baseDir?: "ltr" | "rtl" | "auto";

  /** text orientation in degrees — affects layout dimensions */
  orientation?: 0 | 90 | 180 | 270;

  /** image to display through text letterforms (clip-image effect) */
  clipImage?: PhotoNode;

  /** resolved paragraph (internal) */
  blocks?: SoneParagraphBlock[];
}

export type RequiredNonNullValues<T> = {
  [K in keyof T]-?: NonUndefined<T[K]>;
};

export type DefaultTextProps = RequiredNonNullValues<
  Omit<
    TextProps,
    | keyof LayoutProps
    | "clipImage"
    | "textWrap"
    | "baseDir"
    | "textDir"
    | "fontVariations"
  >
> &
  Pick<
    TextProps,
    "clipImage" | "textWrap" | "baseDir" | "textDir" | "fontVariations"
  >;

export interface SpanPropsBuilder<T> {
  props: SpanProps;
  color: (value: NonUndefined<TextProps["color"]>) => T;
  size: (value: NonUndefined<TextProps["size"]>) => T;
  font: (...values: NonUndefined<TextProps["font"]>) => T;
  style: (value: NonUndefined<TextProps["style"]>) => T;
  weight: (value: NonUndefined<TextProps["weight"]>) => T;
  letterSpacing: (value: NonUndefined<TextProps["letterSpacing"]>) => T;
  wordSpacing: (value: NonUndefined<TextProps["wordSpacing"]>) => T;
  textScale: (value: NonUndefined<TextProps["textScale"]>) => T;
  fontVariation: (axis: string, value: number) => T;

  underline: (value?: NonUndefined<TextProps["underline"]>) => T;
  underlineColor: (value?: TextProps["underlineColor"]) => T;

  lineThrough: (value?: NonUndefined<TextProps["lineThrough"]>) => T;
  lineThroughColor: (value?: TextProps["lineThroughColor"]) => T;

  overline: (value?: NonUndefined<TextProps["overline"]>) => T;
  overlineColor: (value?: TextProps["overlineColor"]) => T;

  highlight: (value?: TextProps["highlightColor"]) => T;

  dropShadow: (...values: NonUndefined<TextProps["dropShadows"]>) => T;
  strokeColor: (value: NonUndefined<TextProps["strokeColor"]>) => T;
  strokeWidth: (value: NonUndefined<TextProps["strokeWidth"]>) => T;
  offsetY: (value: NonUndefined<TextProps["offsetY"]>) => T;
  textDir: (value: NonUndefined<SpanProps["textDir"]>) => T;
  tag: (value: NonUndefined<SpanProps["tag"]>) => T;
}

/**
 * Styled text span within a text block
 */
export interface SpanNode extends SpanPropsBuilder<SpanNode> {
  type: "span";
  /** the text content */
  children: string;
}

export interface TextPropsBuilder<T>
  extends Omit<
      LayoutPropsBuilder<T, TextProps>,
      | "size"
      | "alignContent"
      | "alignItems"
      | "justifyContent"
      | "gap"
      | "rowGap"
      | "columnGap"
      | "wrap"
      | "direction"
      | "display"
      | "overflow"
    >,
    Omit<SpanPropsBuilder<T>, "props"> {
  nowrap(): T;
  maxLines(value: NonUndefined<TextProps["maxLines"]>): T;
  wrap(value?: boolean): T;
  lineBreak(value: NonUndefined<TextProps["lineBreak"]>): T;
  textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T;
  lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T;
  paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T;
  align(value: NonUndefined<TextProps["align"]>): T;
  indent(value: NonUndefined<TextProps["indentSize"]>): T;
  hangingIndent(value: NonUndefined<TextProps["hangingIndentSize"]>): T;
  tabStops(...values: number[]): T;
  tabLeader(char: NonUndefined<TextProps["tabLeader"]>): T;
  autofit(value?: NonUndefined<TextProps["autofit"]>): T;
  minSize(value: NonUndefined<TextProps["minSize"]>): T;
  maxSize(value: NonUndefined<TextProps["maxSize"]>): T;
  minTextScale(value: NonUndefined<TextProps["minTextScale"]>): T;
  orientation(value: 0 | 90 | 180 | 270): T;
  clipImage(value: PhotoNode): T;
  baseDir(value: NonUndefined<TextProps["baseDir"]>): T;
  textWrap(value: NonUndefined<TextProps["textWrap"]>): T;
}

/**
 * Text block containing styled spans and plain strings
 */
export interface TextNode extends TextPropsBuilder<TextNode> {
  id: number;
  type: "text";
  /** mixed content */
  children: Array<string | SpanNode>;
}

export type TextDefaultProps = Omit<TextProps, keyof LayoutProps>;

export interface TextDefaultPropsBuilder<T>
  extends Omit<SpanPropsBuilder<T>, "props"> {
  props: TextDefaultProps;
  nowrap(): T;
  maxLines(value: NonUndefined<TextProps["maxLines"]>): T;
  wrap(value?: boolean): T;
  lineBreak(value: NonUndefined<TextProps["lineBreak"]>): T;
  textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T;
  lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T;
  paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T;
  align(value: NonUndefined<TextProps["align"]>): T;
  indent(value: NonUndefined<TextProps["indentSize"]>): T;
}

/**
 * Text defaults container - sets text properties for child nodes
 */
export interface TextDefaultNode
  extends TextDefaultPropsBuilder<TextDefaultNode> {
  type: "text-default";
  children: SoneNode[];
}

function spanPropsBuilder<T>(props: SpanProps = {}): SpanPropsBuilder<T> {
  return {
    props,
    underline(value?: NonUndefined<TextProps["underline"]>) {
      props.underline = value == null ? 1.0 : value;
      return this as unknown as T;
    },
    underlineColor(value) {
      props.underlineColor = value;
      return this as unknown as T;
    },
    overline(value?: NonUndefined<TextProps["overline"]>) {
      props.overline = value == null ? 1.0 : value;
      return this as unknown as T;
    },
    overlineColor(value) {
      props.overlineColor = value;
      return this as unknown as T;
    },
    lineThrough(value?: NonUndefined<TextProps["lineThrough"]>) {
      props.lineThrough = value == null ? 1.0 : value;
      return this as unknown as T;
    },
    lineThroughColor(value) {
      props.lineThroughColor = value;
      return this as unknown as T;
    },

    highlight(value) {
      props.highlightColor = value;
      return this as unknown as T;
    },
    offsetY(value) {
      props.offsetY = value;
      return this as unknown as T;
    },
    color(value: NonUndefined<TextProps["color"]>): T {
      props.color = value;
      return this as unknown as T;
    },
    size(value: NonUndefined<TextProps["size"]>): T {
      props.size = value;
      return this as unknown as T;
    },
    font(...values: NonUndefined<TextProps["font"]>): T {
      props.font = values;
      return this as unknown as T;
    },
    style(value: NonUndefined<TextProps["style"]>): T {
      props.style = value;
      return this as unknown as T;
    },
    weight(value: NonUndefined<TextProps["weight"]>): T {
      props.weight = value;
      return this as unknown as T;
    },
    letterSpacing(value: NonUndefined<TextProps["letterSpacing"]>): T {
      props.letterSpacing = value;
      return this as unknown as T;
    },
    textScale(value: NonUndefined<TextProps["textScale"]>): T {
      props.textScale = value;
      return this as unknown as T;
    },
    fontVariation(axis: string, value: number): T {
      if (!/^[ -~]{4}$/.test(axis)) {
        throw new TypeError(
          `Font variation axes have four-letter tags such as "wdth", not "${axis}".`,
        );
      }
      props.fontVariations = { ...props.fontVariations, [axis]: value };
      return this as unknown as T;
    },
    wordSpacing(value: NonUndefined<TextProps["wordSpacing"]>): T {
      props.wordSpacing = value;
      return this as unknown as T;
    },
    strokeColor(value: NonUndefined<TextProps["strokeColor"]>): T {
      props.strokeColor = value;
      return this as unknown as T;
    },
    strokeWidth(value: NonUndefined<TextProps["strokeWidth"]>): T {
      props.strokeWidth = value;
      return this as unknown as T;
    },
    textDir(value: NonUndefined<SpanProps["textDir"]>): T {
      props.textDir = value;
      return this as unknown as T;
    },
    tag(value: NonUndefined<SpanProps["tag"]>): T {
      props.tag = value;
      return this as unknown as T;
    },
    dropShadow(...values: NonUndefined<TextProps["dropShadows"]>): T {
      if (props.dropShadows == null) {
        props.dropShadows = [];
      }
      props.dropShadows.push(...values);
      return this as unknown as T;
    },
  };
}

function textPropsBuilder<T>(props: TextProps = {}): TextPropsBuilder<T> {
  return {
    ...layoutPropsBuilder<T>(props),
    ...spanPropsBuilder(props),
    nowrap(): T {
      props.nowrap = true;
      return this as unknown as T;
    },
    maxLines(value) {
      props.maxLines = value;
      return this as unknown as T;
    },
    autofit(value) {
      props.autofit = value ?? true;
      return this as unknown as T;
    },
    minSize(value) {
      props.minSize = value;
      return this as unknown as T;
    },
    maxSize(value) {
      props.maxSize = value;
      return this as unknown as T;
    },
    minTextScale(value) {
      props.minTextScale = value;
      return this as unknown as T;
    },
    wrap(value?: boolean): T {
      props.nowrap = !value;
      return this as unknown as T;
    },
    lineBreak(value: NonUndefined<TextProps["lineBreak"]>): T {
      props.lineBreak = value;
      return this as unknown as T;
    },
    textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T {
      props.textOverflow = value;
      return this as unknown as T;
    },
    lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T {
      props.lineHeight = value;
      return this as unknown as T;
    },
    paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T {
      props.paragraphSpacing = value;
      return this as unknown as T;
    },
    align(value: NonUndefined<TextProps["align"]>): T {
      props.align = value;
      return this as unknown as T;
    },
    indent(value: NonUndefined<TextProps["indentSize"]>): T {
      props.indentSize = value;
      return this as unknown as T;
    },
    hangingIndent(value: NonUndefined<TextProps["hangingIndentSize"]>): T {
      props.hangingIndentSize = value;
      return this as unknown as T;
    },
    tabStops(...values: number[]): T {
      props.tabStops = values;
      return this as unknown as T;
    },
    tabLeader(char: NonUndefined<TextProps["tabLeader"]>): T {
      props.tabLeader = char;
      return this as unknown as T;
    },
    orientation(value: 0 | 90 | 180 | 270): T {
      props.orientation = value;
      return this as unknown as T;
    },
    baseDir(value: NonUndefined<TextProps["baseDir"]>): T {
      props.baseDir = value;
      return this as unknown as T;
    },
    clipImage(value: PhotoNode): T {
      props.clipImage = value;
      return this as unknown as T;
    },
    textWrap(value: NonUndefined<TextProps["textWrap"]>): T {
      props.textWrap = value;
      return this as unknown as T;
    },
    props,
  };
}

/**
 * Creates a styled text span
 * @param children - the text content
 * @example Span("Hello").color("red").size(16)
 */
export function Span(children: string): SpanNode {
  return {
    type: "span",
    children,
    ...spanPropsBuilder(),
  };
}

function textDefaultPropsBuilder<T>(
  props: TextDefaultProps,
): TextDefaultPropsBuilder<T> {
  return {
    ...spanPropsBuilder(props),
    nowrap(): T {
      props.nowrap = true;
      return this as unknown as T;
    },
    maxLines(value) {
      props.maxLines = value;
      return this as unknown as T;
    },
    wrap(value?: boolean): T {
      props.nowrap = !value;
      return this as unknown as T;
    },
    lineBreak(value: NonUndefined<TextProps["lineBreak"]>): T {
      props.lineBreak = value;
      return this as unknown as T;
    },
    textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T {
      props.textOverflow = value;
      return this as unknown as T;
    },
    lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T {
      props.lineHeight = value;
      return this as unknown as T;
    },
    paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T {
      props.paragraphSpacing = value;
      return this as unknown as T;
    },
    align(value: NonUndefined<TextProps["align"]>): T {
      props.align = value;
      return this as unknown as T;
    },
    indent(value: NonUndefined<TextProps["indentSize"]>): T {
      props.indentSize = value;
      return this as unknown as T;
    },

    props,
  };
}

/**
 * Creates a text defaults container for cascading text properties
 * @param children - child nodes that will inherit text properties
 * @example TextDefault(Text("Hello")).color("blue") // all child text inherits blue color
 */
export function TextDefault(...children: SoneNode[]): TextDefaultNode {
  return {
    type: "text-default",
    children,
    ...textDefaultPropsBuilder({}),
  };
}

/**
 * Creates a text block with mixed content
 * @param children - strings and span nodes
 * @example Text("Hello ", Span("world").color("red")).size(14)
 */
export function Text(
  ...children: Array<SpanNode | string | undefined | null>
): TextNode {
  return {
    id: -1,
    type: "text",
    children: children.filter((c) => c != null),
    ...textPropsBuilder(),
  };
}
