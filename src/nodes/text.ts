/**
 * Text, spans and inherited text properties.
 */
import type { GradientNode } from "../css/gradient.ts";
import { checkLink } from "../css/link.ts";
import type { CssShadowProperties } from "../css/shadow.ts";
import type { Length, LengthPercentage } from "../css/units.ts";
import type { SoneNode } from "./index.ts";
import {
  type ColorValue,
  checkDirection,
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";
import type { PhotoNode } from "./photo.ts";
import {
  REMOVED_FROM_TEXT,
  RENAMED_IN_SPANS,
  RENAMED_IN_TEXT,
} from "./renamed.ts";

/**
 * Font family: the name of a loaded font, or a generic one
 */
export type FontValue = "sans-serif" | "serif" | "monospace" | (string & {});

/** What a line along text looks like. */
export type DecorationStyle = "solid" | "double" | "dotted" | "dashed" | "wavy";

/**
 * Text styling properties for spans and text
 */
export interface SpanProps {
  /** Debug identifier for development */
  tag?: string;
  /** font size in pixels, or relative to the text around it: `"1.5em"` */
  size?: LengthPercentage;
  /** text color or gradient */
  color?: ColorValue | GradientNode[];
  /** font family stack @example ["Arial", "sans-serif"] */
  font?: FontValue[];
  style?: "normal" | "italic" | "oblique";
  /** font weight @example 100-900 or "bold" */
  weight?: "normal" | "bold" | "lighter" | "bolder" | (string & {}) | number;
  /** Space between characters: pixels, or relative to the font size such as `"-0.02em"` */
  letterSpacing?: Length;
  /** spacing between words */
  wordSpacing?: Length;
  /** text shadows */
  dropShadows?: Array<CssShadowProperties | string>;
  /** text outline color */
  strokeColor?: ColorValue;
  /** text outline width */
  strokeWidth?: Length;

  /** horizontal scale of the letters: 0.8 makes them 20% narrower */
  textScale?: number;
  /** variable font axes by their four-letter tag, such as `{ wdth: 80 }` */
  fontVariations?: Record<string, number>;
  /** OpenType features by their four-letter tag, such as `{ tnum: 1 }` */
  fontFeatures?: Record<string, number>;
  /** change the case of letters, as in CSS */
  textTransform?: "none" | "uppercase" | "lowercase" | "capitalize";
  /** small letters above or below the others */
  script?: "normal" | "super" | "sub";

  /** Move the letters down, or up if it is negative */
  offsetY?: Length;

  /**
   * The direction of this span, if it is not that of the text around it: `rtl`
   * for Arabic or Hebrew in a text from left to right.
   */
  direction?: "ltr" | "rtl";

  /** underline thickness; `"auto"` depends on the font size */
  underline?: Length | "auto";
  underlineColor?: ColorValue | null;
  underlineStyle?: DecorationStyle;
  /** from the baseline to the top of the underline */
  underlineOffset?: Length;

  /** strikethrough thickness */
  lineThrough?: Length | "auto";
  lineThroughColor?: ColorValue | null;
  lineThroughStyle?: DecorationStyle;

  /** overline thickness */
  overline?: Length | "auto";
  overlineColor?: ColorValue | null;
  overlineStyle?: DecorationStyle;

  /** background highlight */
  highlightColor?: ColorValue | null;

  /** `nowrap` keeps it on one line, while the text around it wraps */
  textWrap?: "nowrap";

  /** Where a click leads, in PDF and SVG. */
  link?: string;
}

/**
 * How a text wraps:
 * - `wrap` fills one line after the other
 * - `nowrap` keeps it on one line
 * - `balance` makes the lines about as long as each other, for headings
 * - `pretty` evens out the gaps of a whole paragraph (Knuth-Plass)
 */
export type TextWrap = "wrap" | "nowrap" | "balance" | "pretty";

/**
 * Where lines can end, as in CSS:
 * - `normal` after a word, which Khmer, Thai, Lao and Burmese have no spaces
 *   between, and after nearly every letter in Chinese and Japanese
 * - `break-all` after any letter, so that every line is full
 * - `keep-all` only at spaces and punctuation in these too. A part that is too
 *   long for a line still breaks as usual.
 */
export type WordBreak = "normal" | "break-all" | "keep-all";

/**
 * How strict lines are about what they begin with, as in CSS:
 * - `auto` what browsers do
 * - `loose` for short lines, as in newspapers: `々` and `…` can begin one
 * - `normal` like `loose`, but not before `々`, `…` and some others
 * - `strict` not before small kana, such as `っ` and `ー`, either
 * - `anywhere` after any letter, space or punctuation
 */
export type LineBreak = "auto" | "loose" | "normal" | "strict" | "anywhere";

/**
 * What happens to a word that is longer than its line, as in CSS:
 * - `break-word` divides it, which is the default here
 * - `anywhere` too, and a box around the text can get as narrow as a letter
 * - `normal` lets it run over the end
 */
export type OverflowWrap = "break-word" | "anywhere" | "normal";

/**
 * Whether lines can end at a soft hyphen, `"\u00ad"`, which then shows a hyphen:
 * - `manual` they can
 * - `none` they cannot
 */
export type Hyphens = "manual" | "none";

/**
 * What to do with spaces, tabs and line breaks, as in CSS:
 * - `preserve` keeps them all, like `white-space: pre-wrap`
 * - `collapse` turns any number of them into one space, like HTML
 * - `preserve-breaks` does too, but keeps line breaks, like `pre-line`
 * - `break-spaces` keeps them all, and those at the end of a line take up room
 */
export type WhiteSpaceCollapse =
  | "preserve"
  | "collapse"
  | "preserve-breaks"
  | "break-spaces";

/** `start` is where lines begin, which is on the right for Arabic. */
export type TextAlign =
  | "left"
  | "right"
  | "center"
  | "justify"
  | "start"
  | "end";

/**
 * Where the lines of `.align("justify")` get wider:
 * - `inter-word` at the spaces, the default. A line without spaces stays as it is
 * - `inter-character` between all letters, for scripts without spaces between
 *   words, such as Khmer or Chinese
 */
export type TextJustify = "inter-word" | "inter-character";

/**
 * Text block properties extending span properties
 */
export interface TextProps
  extends Omit<SpanProps, "direction" | "textWrap">,
    Omit<LayoutProps, "direction"> {
  /** clamp visible lines before drawing */
  maxLines?: number;
  /** overflow treatment for truncated text */
  textOverflow?: "clip" | "ellipsis";
  /**
   * how far apart lines are: a multiple of the font size, a length, or `normal`
   * for what the font asks for
   * @example 1.5, "18pt", "150%"
   */
  lineHeight?: LengthPercentage | "normal";
  /** space between paragraphs, which newlines separate, in pixels */
  paragraphSpacing?: Length;
  /** first line indent in pixels */
  indentSize?: Length;
  /** subsequent lines indent */
  hangingIndentSize?: Length;
  /** tab stop positions in pixels, relative to the text content left edge */
  tabStops?: Length[];
  /** character used to fill tab stop gaps, e.g. "." for dot leader (MS Word style) */
  tabLeader?: string;
  /** how far apart tab stops are: a number of spaces, or a length */
  tabSize?: number | string;
  /** text alignment */
  align?: TextAlign;
  /** alignment of the last line of each paragraph, if it is not the same */
  alignLast?: TextAlign | "auto";

  /** where lines break, as in CSS */
  textWrap?: TextWrap;
  /** where lines can end */
  wordBreak?: WordBreak;
  /** how strict lines are about what they begin with */
  lineBreak?: LineBreak;
  /** what happens to a word that is longer than its line */
  overflowWrap?: OverflowWrap;
  /** whether lines can end at a soft hyphen */
  hyphens?: Hyphens;
  /** what a line ends with at a soft hyphen */
  hyphenateCharacter?: string;
  /** what to do with spaces, tabs and line breaks */
  whiteSpaceCollapse?: WhiteSpaceCollapse;
  /** where justified lines get wider */
  textJustify?: TextJustify;

  /** where the first baseline is, from the top of what the text is placed in */
  baseline?: LengthPercentage;

  /**
   * scale the font to fill the box: its width if the text does not wrap, else
   * its height
   */
  autofit?: boolean;
  /** smallest font size `autofit` may choose, in pixels */
  minSize?: Length;
  /** largest font size `autofit` may choose, in pixels */
  maxSize?: Length;
  /** how narrow `autofit` may make the letters before it shrinks the font */
  minTextScale?: number;

  /**
   * The direction of the paragraphs: `rtl` for Arabic or Hebrew, which also
   * aligns them to the right, or `auto` for that of the first letter.
   */
  direction?: "ltr" | "rtl" | "auto";

  /** text orientation in degrees — affects layout dimensions */
  orientation?: 0 | 90 | 180 | 270;

  /** whether lines run from top to bottom, and the side the first one is at */
  writingMode?: "horizontal-tb" | "vertical-rl" | "vertical-lr";

  /** image to display through text letterforms (clip-image effect) */
  clipImage?: PhotoNode;

  /** Level of a heading, 1 being the title. */
  heading?: 1 | 2 | 3 | 4 | 5 | 6;
}

export type RequiredNonNullValues<T> = {
  [K in keyof T]-?: NonUndefined<T[K]>;
};

export type DefaultTextProps = RequiredNonNullValues<
  Omit<
    TextProps,
    | keyof LayoutProps
    | "clipImage"
    | "direction"
    | "writingMode"
    | "fontVariations"
    | "hyphenateCharacter"
    | "fontFeatures"
    | "underlineOffset"
    | "link"
    | "heading"
    | "baseline"
  >
> &
  Pick<
    TextProps,
    | "clipImage"
    | "direction"
    | "writingMode"
    | "fontVariations"
    | "hyphenateCharacter"
    | "fontFeatures"
    | "underlineOffset"
    | "link"
    | "heading"
    | "baseline"
  >;

export interface SpanPropsBuilder<T> {
  props: SpanProps;
  color: (value: NonUndefined<TextProps["color"]>) => T;
  size: (value: NonUndefined<TextProps["size"]>) => T;
  font: (...values: NonUndefined<TextProps["font"]>) => T;
  /**
   * `italic` and `oblique` need a font file for it, or letters are slanted
   */
  style: (value: NonUndefined<TextProps["style"]>) => T;
  weight: (value: NonUndefined<TextProps["weight"]>) => T;
  letterSpacing: (value: NonUndefined<TextProps["letterSpacing"]>) => T;
  wordSpacing: (value: NonUndefined<TextProps["wordSpacing"]>) => T;
  textScale: (value: NonUndefined<TextProps["textScale"]>) => T;
  /**
   * Set an axis of a variable font
   * @example fontVariation("wdth", 75)
   */
  fontVariation: (axis: string, value: number) => T;
  /**
   * Turn an OpenType feature of the font on or off, by its four-letter tag.
   * A font without the feature ignores it.
   * @example fontFeature("ss01")
   * @example fontFeature("liga", 0) // no ligatures
   */
  fontFeature: (tag: string, value?: number | boolean) => T;
  /** Digits that are all as wide, so that they line up in columns */
  tabularNums: (value?: boolean) => T;
  /** Lowercase letters as small capitals, if the font has them */
  smallCaps: (value?: boolean) => T;
  /** Fractions such as `1/2` as one sign, if the font has them */
  fractions: (value?: boolean) => T;
  /** Change the case of letters */
  textTransform: (value: NonUndefined<TextProps["textTransform"]>) => T;
  /**
   * Small letters above the others, as in x². They are the font's own if it has
   * them for all of the text.
   */
  superscript: () => T;
  /** Small letters below the others, as in H₂O */
  subscript: () => T;

  /** Without a thickness, it depends on the font size */
  underline: (value?: NonUndefined<TextProps["underline"]>) => T;
  /** Without a color, it is that of the text */
  underlineColor: (value?: TextProps["underlineColor"]) => T;
  /** What the underline looks like */
  underlineStyle: (value: DecorationStyle) => T;
  /** How far below the baseline the underline is. Negative moves it up. */
  underlineOffset: (value: Length) => T;

  lineThrough: (value?: NonUndefined<TextProps["lineThrough"]>) => T;
  /** Without a color, it is that of the text */
  lineThroughColor: (value?: TextProps["lineThroughColor"]) => T;
  /** What the line through the text looks like */
  lineThroughStyle: (value: DecorationStyle) => T;

  overline: (value?: NonUndefined<TextProps["overline"]>) => T;
  /** Without a color, it is that of the text */
  overlineColor: (value?: TextProps["overlineColor"]) => T;
  /** What the line above the text looks like */
  overlineStyle: (value: DecorationStyle) => T;

  /** A color behind the text, as from a marker */
  highlight: (value?: TextProps["highlightColor"]) => T;

  /**
   * Shadows of the letters
   * @example dropShadow("0 2px 4px rgb(0 0 0 / 40%)")
   */
  dropShadow: (...values: NonUndefined<TextProps["dropShadows"]>) => T;
  strokeColor: (value: NonUndefined<TextProps["strokeColor"]>) => T;
  strokeWidth: (value: NonUndefined<TextProps["strokeWidth"]>) => T;
  offsetY: (value: NonUndefined<TextProps["offsetY"]>) => T;
  /** The direction of this part, if it is not that of the text around it */
  direction: (value: NonUndefined<SpanProps["direction"]>) => T;
  tag: (value: NonUndefined<SpanProps["tag"]>) => T;
}

/**
 * Styled text span within a text block
 */
export interface SpanNode extends SpanPropsBuilder<SpanNode> {
  type: "span";
  /** the text content */
  children: string;
  /**
   * `nowrap` keeps it on one line, while the text around it wraps
   * @example Text("Call ", Span("012 345 678").textWrap("nowrap"))
   */
  textWrap(value: "nowrap"): SpanNode;
  /**
   * Make it a link, in PDF and SVG
   * @param url `http:`, `https:`, `mailto:` or `tel:`, or `#` and the name of an
   *   `.anchor()`
   */
  link(url: string): SpanNode;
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
    Omit<SpanPropsBuilder<T>, "props" | "direction" | "textWrap"> {
  maxLines(value: NonUndefined<TextProps["maxLines"]>): T;
  textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T;
  /**
   * How far apart lines are. A number is a multiple of the font size.
   * @example lineHeight(1.5)
   * @example lineHeight("18pt")
   */
  lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T;
  paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T;
  align(value: NonUndefined<TextProps["align"]>): T;
  /**
   * Align the last line of each paragraph in another way, such as `justify` for
   * a title that goes from one side to the other.
   */
  alignLast(value: NonUndefined<TextProps["alignLast"]>): T;
  /** Space before the first line of a paragraph */
  indent(value: NonUndefined<TextProps["indentSize"]>): T;
  /** Space before every line of a paragraph but the first */
  hangingIndent(value: NonUndefined<TextProps["hangingIndentSize"]>): T;
  tabStops(...values: Length[]): T;
  /**
   * How far apart tab stops are, for text without `.tabStops()`: a number of
   * spaces, which is 8 unless it is set, or a length.
   * @example tabSize(4)
   * @example tabSize("20px")
   */
  tabSize(value: NonUndefined<TextProps["tabSize"]>): T;
  tabLeader(char: NonUndefined<TextProps["tabLeader"]>): T;
  autofit(value?: NonUndefined<TextProps["autofit"]>): T;
  minSize(value: NonUndefined<TextProps["minSize"]>): T;
  maxSize(value: NonUndefined<TextProps["maxSize"]>): T;
  minTextScale(value: NonUndefined<TextProps["minTextScale"]>): T;
  orientation(value: 0 | 90 | 180 | 270): T;
  /**
   * Write from top to bottom: `vertical-rl` for Japanese and Chinese, with the
   * first line on the right, and `vertical-lr` for Mongolian.
   *
   * Lines are as long as the text is high, so set `.height()` to wrap it. Letters
   * such as `あ` and `漢` are upright and others, such as `abc`, lie on their
   * side. A box in the text is upright too: `Text("12")` for two digits next to
   * each other. The top of a line is its left, as in `.align("left")`.
   */
  writingMode(value: NonUndefined<TextProps["writingMode"]>): T;
  clipImage(value: PhotoNode): T;
  /**
   * The direction of the paragraphs. `rtl` also aligns them to the right, and
   * `auto` takes that of the first letter.
   */
  direction(value: NonUndefined<TextProps["direction"]>): T;
  /**
   * Where lines break: `nowrap` for a single line, `balance` for lines of about
   * the same length, `pretty` for even gaps in a paragraph.
   */
  textWrap(value: TextWrap): T;
  /**
   * `keep-all` only ends lines at spaces, for a Khmer name that should stay
   * whole. Unlike in CSS, that goes for every script. `break-all` ends them after
   * any letter.
   */
  wordBreak(value: WordBreak): T;
  /**
   * How strict lines are about what they begin with, mostly for Japanese and
   * Chinese. `anywhere` ends them after any character.
   */
  lineBreak(value: LineBreak): T;
  /**
   * What happens to a word that is longer than its line. It is divided, unless
   * this is `normal`.
   */
  overflowWrap(value: OverflowWrap): T;
  /** `none` makes nothing of soft hyphens, `"\u00ad"`. */
  hyphens(value: Hyphens): T;
  /** What a line ends with at a soft hyphen, instead of a hyphen */
  hyphenateCharacter(value: string): T;
  /**
   * What to do with spaces, tabs and line breaks. All are kept, unless this is
   * `collapse`, for text that is written over several lines of code.
   */
  whiteSpaceCollapse(value: WhiteSpaceCollapse): T;
  /**
   * Where the lines of `.align("justify")` get wider: only at the spaces, or
   * between all letters with `inter-character`, as for Khmer.
   */
  textJustify(value: TextJustify): T;
  /**
   * Place the text by the line its letters stand on, instead of `.top()`. It
   * needs `.position("absolute")`, and is the baseline of the first line.
   * @example Text("21").position("absolute").left(120).baseline(300)
   */
  baseline(value: NonUndefined<TextProps["baseline"]>): T;
  /**
   * Make it a heading in tagged PDFs and their bookmarks. It does not change how
   * the text looks.
   * @param level 1 for the title, up to 6
   */
  heading(level: NonUndefined<TextProps["heading"]>): T;
}

/** A box among text, placed as if it were a letter. */
export type InlineNode = NonNullable<SoneNode>;

/**
 * Text block containing plain strings, styled spans and boxes
 */
export interface TextNode extends TextPropsBuilder<TextNode> {
  id: number;
  type: "text";
  /** mixed content */
  children: Array<string | SpanNode | InlineNode>;
}

export type TextDefaultProps = Omit<TextProps, keyof LayoutProps | "baseline"> &
  Pick<TextProps, "direction">;

export interface TextDefaultPropsBuilder<T>
  extends Omit<SpanPropsBuilder<T>, "props" | "direction" | "textWrap"> {
  props: TextDefaultProps;
  /** The direction of the paragraphs in it, not of its boxes */
  direction(value: NonUndefined<TextProps["direction"]>): T;
  /** See `.textWrap()` of `Text` */
  textWrap(value: TextWrap): T;
  /** See `.wordBreak()` of `Text` */
  wordBreak(value: WordBreak): T;
  /** See `.lineBreak()` of `Text` */
  lineBreak(value: LineBreak): T;
  /** See `.overflowWrap()` of `Text` */
  overflowWrap(value: OverflowWrap): T;
  /** See `.hyphens()` of `Text` */
  hyphens(value: Hyphens): T;
  /** See `.hyphenateCharacter()` of `Text` */
  hyphenateCharacter(value: string): T;
  /** See `.whiteSpaceCollapse()` of `Text` */
  whiteSpaceCollapse(value: WhiteSpaceCollapse): T;
  /** See `.tabSize()` of `Text` */
  tabSize(value: NonUndefined<TextProps["tabSize"]>): T;
  /** See `.alignLast()` of `Text` */
  alignLast(value: NonUndefined<TextProps["alignLast"]>): T;
  /** See `.textJustify()` of `Text` */
  textJustify(value: TextJustify): T;
  /** See `.maxLines()` of `Text` */
  maxLines(value: NonUndefined<TextProps["maxLines"]>): T;
  /** See `.textOverflow()` of `Text` */
  textOverflow(value: NonUndefined<TextProps["textOverflow"]>): T;
  /** See `.lineHeight()` of `Text` */
  lineHeight(value: NonUndefined<TextProps["lineHeight"]>): T;
  /** See `.paragraphSpacing()` of `Text` */
  paragraphSpacing(value: NonUndefined<TextProps["paragraphSpacing"]>): T;
  /** See `.align()` of `Text` */
  align(value: NonUndefined<TextProps["align"]>): T;
  /** See `.indent()` of `Text` */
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

function checkTag(tag: string, what: string, example: string): void {
  if (/^[ -~]{4}$/.test(tag)) return;
  throw new TypeError(
    `${what} have four-letter tags such as "${example}", not "${tag}".`,
  );
}

const WRAPS: TextWrap[] = ["wrap", "nowrap", "balance", "pretty"];
const BREAKS: WordBreak[] = ["normal", "break-all", "keep-all"];
const STRICTNESS: LineBreak[] = [
  "auto",
  "loose",
  "normal",
  "strict",
  "anywhere",
];
const OVERFLOWS: OverflowWrap[] = ["break-word", "anywhere", "normal"];
const HYPHENS: Hyphens[] = ["manual", "none"];
const COLLAPSES: WhiteSpaceCollapse[] = [
  "preserve",
  "collapse",
  "preserve-breaks",
  "break-spaces",
];
const JUSTIFIES: TextJustify[] = ["inter-word", "inter-character"];
const ALIGNS: TextAlign[] = [
  "left",
  "right",
  "center",
  "justify",
  "start",
  "end",
];

function checkOne<V>(method: string, value: V, known: V[]): V {
  if (known.includes(value)) return value;
  const values = known.map((name) => JSON.stringify(name)).join(", ");
  throw new TypeError(
    `.${method}() takes one of ${values}, not ${JSON.stringify(value)}.`,
  );
}

/** What says how the lines of a text are made, for `Text` and `TextDefault`. */
function linesBuilder<T>(
  props: TextProps | TextDefaultProps,
): Pick<
  TextPropsBuilder<T>,
  | "align"
  | "alignLast"
  | "hyphenateCharacter"
  | "hyphens"
  | "lineBreak"
  | "overflowWrap"
  | "tabSize"
  | "textJustify"
  | "textWrap"
  | "whiteSpaceCollapse"
  | "wordBreak"
> {
  return {
    align(value) {
      props.align = checkOne("align", value, ALIGNS);
      return this as unknown as T;
    },
    alignLast(value) {
      props.alignLast = checkOne("alignLast", value, ["auto", ...ALIGNS]);
      return this as unknown as T;
    },
    hyphenateCharacter(value) {
      if (typeof value !== "string") {
        throw new TypeError(
          `.hyphenateCharacter() takes a string, not ${JSON.stringify(value)}.`,
        );
      }
      props.hyphenateCharacter = value;
      return this as unknown as T;
    },
    hyphens(value) {
      if ((value as string) === "auto") {
        throw new TypeError(
          'Sone has no dictionaries to divide words with, so .hyphens("auto") does not work. Put a soft hyphen, "\\u00ad", where a word can be divided. The npm package "hyphen" does that.',
        );
      }
      props.hyphens = checkOne("hyphens", value, HYPHENS);
      return this as unknown as T;
    },
    lineBreak(value) {
      const old = { "knuth-plass": "pretty", greedy: "wrap" }[value as string];
      if (old != null) {
        throw new Error(
          `.lineBreak(${JSON.stringify(value)}) has another name in Sone 2. Use .textWrap(${JSON.stringify(old)}).`,
        );
      }
      props.lineBreak = checkOne("lineBreak", value, STRICTNESS);
      return this as unknown as T;
    },
    overflowWrap(value) {
      props.overflowWrap = checkOne("overflowWrap", value, OVERFLOWS);
      return this as unknown as T;
    },
    tabSize(value) {
      if (!(typeof value === "string" || value >= 0)) {
        throw new TypeError(
          `.tabSize() takes a number of spaces or a length, not ${JSON.stringify(value)}.`,
        );
      }
      props.tabSize = value;
      return this as unknown as T;
    },
    textJustify(value) {
      props.textJustify = checkOne("textJustify", value, JUSTIFIES);
      return this as unknown as T;
    },
    textWrap(value) {
      props.textWrap = checkOne("textWrap", value, WRAPS);
      return this as unknown as T;
    },
    whiteSpaceCollapse(value) {
      props.whiteSpaceCollapse = checkOne(
        "whiteSpaceCollapse",
        value,
        COLLAPSES,
      );
      return this as unknown as T;
    },
    wordBreak(value) {
      if ((value as string) === "auto-phrase") {
        throw new TypeError(
          'Sone does not know the phrases of Japanese, so .wordBreak("auto-phrase") does not work. Use .wordBreak("keep-all") and put a zero-width space, "\\u200b", between them. The npm package "budoux" finds them.',
        );
      }
      props.wordBreak = checkOne("wordBreak", value, BREAKS);
      return this as unknown as T;
    },
  };
}

function spanPropsBuilder<T>(
  props: SpanProps = {},
): Omit<SpanPropsBuilder<T>, "textWrap"> {
  return {
    ...RENAMED_IN_SPANS,
    props,
    underline(value?: NonUndefined<TextProps["underline"]>) {
      props.underline = value ?? "auto";
      return this as unknown as T;
    },
    underlineStyle(value) {
      props.underlineStyle = value;
      return this as unknown as T;
    },
    underlineOffset(value) {
      props.underlineOffset = value;
      return this as unknown as T;
    },
    underlineColor(value) {
      props.underlineColor = value;
      return this as unknown as T;
    },
    overline(value?: NonUndefined<TextProps["overline"]>) {
      props.overline = value ?? "auto";
      return this as unknown as T;
    },
    overlineStyle(value) {
      props.overlineStyle = value;
      return this as unknown as T;
    },
    overlineColor(value) {
      props.overlineColor = value;
      return this as unknown as T;
    },
    lineThrough(value?: NonUndefined<TextProps["lineThrough"]>) {
      props.lineThrough = value ?? "auto";
      return this as unknown as T;
    },
    lineThroughStyle(value) {
      props.lineThroughStyle = value;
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
      checkTag(axis, "Font variation axes", "wdth");
      props.fontVariations = { ...props.fontVariations, [axis]: value };
      return this as unknown as T;
    },
    fontFeature(tag, value = 1) {
      checkTag(tag, "Font features", "tnum");
      props.fontFeatures = { ...props.fontFeatures, [tag]: Number(value) };
      return this as unknown as T;
    },
    tabularNums(value = true) {
      return this.fontFeature("tnum", value);
    },
    smallCaps(value = true) {
      return this.fontFeature("smcp", value);
    },
    fractions(value = true) {
      return this.fontFeature("frac", value);
    },
    textTransform(value) {
      props.textTransform = value;
      return this as unknown as T;
    },
    superscript() {
      props.script = "super";
      return this as unknown as T;
    },
    subscript() {
      props.script = "sub";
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
    direction(value: NonUndefined<SpanProps["direction"]>): T {
      checkDirection(value, ["ltr", "rtl"]);
      props.direction = value;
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
    ...layoutPropsBuilder<T>(props as LayoutProps),
    ...spanPropsBuilder(props as SpanProps),
    ...RENAMED_IN_TEXT,
    ...REMOVED_FROM_TEXT,
    ...linesBuilder<T>(props),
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
    writingMode(value: NonUndefined<TextProps["writingMode"]>): T {
      props.writingMode = value;
      return this as unknown as T;
    },
    orientation(value: 0 | 90 | 180 | 270): T {
      props.orientation = value;
      return this as unknown as T;
    },
    direction(value: NonUndefined<TextProps["direction"]>): T {
      checkDirection(value, ["ltr", "rtl", "auto"]);
      props.direction = value;
      return this as unknown as T;
    },
    clipImage(value: PhotoNode): T {
      props.clipImage = value;
      return this as unknown as T;
    },
    baseline(value: NonUndefined<TextProps["baseline"]>): T {
      props.baseline = value;
      return this as unknown as T;
    },
    heading(level): T {
      if (![1, 2, 3, 4, 5, 6].includes(level)) {
        throw new RangeError(`Headings have a level of 1 to 6, not ${level}.`);
      }
      props.heading = level;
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
  const props: SpanProps = {};
  return {
    type: "span",
    children,
    ...spanPropsBuilder<SpanNode>(props),
    textWrap(value) {
      props.textWrap = checkOne("textWrap", value, ["nowrap"]);
      return this;
    },
    link(url) {
      props.link = checkLink(url);
      return this;
    },
  };
}

/**
 * Text that leads somewhere, in PDF and SVG. It looks like the text around it.
 * @param text - what to click on
 * @param url - `http:`, `https:`, `mailto:` or `tel:`, or `#` and the name of an
 *   `.anchor()`
 * @example Text("Read ", Link("the docs", "https://example.com").underline())
 */
export function Link(text: string, url: string): SpanNode {
  return Span(text).link(url);
}

function textDefaultPropsBuilder<T>(
  props: TextDefaultProps,
): TextDefaultPropsBuilder<T> {
  return {
    ...spanPropsBuilder(props as SpanProps),
    ...RENAMED_IN_TEXT,
    ...linesBuilder<T>(props),
    direction(value: NonUndefined<TextProps["direction"]>): T {
      checkDirection(value, ["ltr", "rtl", "auto"]);
      props.direction = value;
      return this as unknown as T;
    },
    maxLines(value) {
      props.maxLines = value;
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
 * @param children - strings, spans, and boxes to place among them
 * @example Text("Hello ", Span("world").color("red")).size(14)
 * @example Text("Press ", Photo("key.png").height(16).verticalAlign("middle"))
 */
export function Text(
  ...children: Array<SpanNode | InlineNode | string | undefined | null>
): TextNode {
  return {
    id: -1,
    type: "text",
    children: children.filter((c) => c != null),
    ...textPropsBuilder(),
  };
}
