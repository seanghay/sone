/**
 * Properties every node has: size, spacing, position, borders and effects.
 */
import type { colors } from "../css/colors.ts";
import { checkLink } from "../css/link.ts";
import type { CssShadowProperties } from "../css/shadow.ts";
import type { Length, LengthPercentage } from "../css/units.ts";
import type { BackgroundValue } from "./background.ts";
import { REMOVED_ANYWHERE, RENAMED_ANYWHERE } from "./renamed.ts";

/**
 * Utility type to ensure non-undefined values
 */
export type NonUndefined<T> = T extends undefined ? never : T;

/**
 * A color as in CSS: a name, a hex number, `rgb()`, `oklch()` and all others.
 * Backgrounds, fills and texts also take a gradient.
 */
export type ColorValue = keyof typeof colors | "transparent" | (string & {});

/**
 * Layout positioning types (similar to CSS position)
 */
export type LayoutPositionType = "static" | "relative" | "absolute";

/**
 * Flexbox direction - same as CSS flex-direction
 */
export type FlexDirection = "column" | "column-reverse" | "row" | "row-reverse";

/**
 * Flexbox align-content values
 */
export type AlignContent =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "space-between"
  | "space-around"
  | "space-evenly";

export type AlignItems =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "baseline";

export type JustifyContent =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "space-between"
  | "space-around"
  | "space-evenly";

/** What the lines of a border or an outline look like. */
export type BorderStyle = "none" | "solid" | "dashed" | "dotted" | "double";

/** How a node mixes with what is behind it, as in CSS `mix-blend-mode`. */
export type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion"
  | "hue"
  | "saturation"
  | "color"
  | "luminosity"
  | "plus-lighter";

/** A place across a box: a side, a distance from the left, or a share. */
export type PositionX = LengthPercentage | "left" | "center" | "right";
/** A place down a box: a side, a distance from the top, or a share. */
export type PositionY = LengthPercentage | "top" | "center" | "bottom";

/** Two positions as one CSS value. */
export function positionOf(x: PositionX, y: PositionY): string {
  const css = (value: PositionX | PositionY) =>
    typeof value === "number" ? `${value}px` : value;
  return `${css(x)} ${css(y)}`;
}

/**
 * Core layout properties - mirrors CSS Flexbox/Grid with additional visual styling
 */
export interface LayoutProps {
  /** Debug identifier for development */
  tag?: string;
  alignContent?: AlignContent;
  alignItems?: AlignItems;
  alignSelf?: AlignItems;
  aspectRatio?: number;
  borderBottomWidth?: Length;
  borderEndWidth?: Length;
  borderLeftWidth?: Length;
  borderRightWidth?: Length;
  borderStartWidth?: Length;
  borderTopWidth?: Length;
  borderWidth?: Length;
  borderInlineWidth?: Length;
  borderBlockWidth?: Length;
  bottom?: LengthPercentage;
  direction?: "ltr" | "rtl";
  display?: "none" | "flex" | "contents";
  end?: LengthPercentage;
  flex?: number;
  flexBasis?: LengthPercentage | "auto";
  flexDirection?: "row" | "column" | "row-reverse" | "column-reverse";
  rowGap?: LengthPercentage;
  gap?: LengthPercentage;
  columnGap?: LengthPercentage;
  flexGrow?: number;
  flexShrink?: number;
  flexWrap?: "wrap" | "nowrap" | "wrap-reverse";
  height?: LengthPercentage | "auto";
  justifyContent?: JustifyContent;
  left?: LengthPercentage;
  margin?: LengthPercentage | "auto";
  marginBottom?: LengthPercentage | "auto";
  marginEnd?: LengthPercentage | "auto";
  marginLeft?: LengthPercentage | "auto";
  marginRight?: LengthPercentage | "auto";
  marginStart?: LengthPercentage | "auto";
  marginTop?: LengthPercentage | "auto";
  marginInline?: LengthPercentage | "auto";
  marginBlock?: LengthPercentage | "auto";
  maxHeight?: LengthPercentage;
  maxWidth?: LengthPercentage;
  minHeight?: LengthPercentage;
  minWidth?: LengthPercentage;
  overflow?: "visible" | "hidden" | "scroll";
  /** Page breaking hint — only meaningful with pages or in columns */
  pageBreak?: "before" | "after" | "avoid";
  padding?: LengthPercentage;
  paddingBottom?: LengthPercentage;
  paddingEnd?: LengthPercentage;
  paddingLeft?: LengthPercentage;
  paddingRight?: LengthPercentage;
  paddingStart?: LengthPercentage;
  paddingTop?: LengthPercentage;
  paddingInline?: LengthPercentage;
  paddingBlock?: LengthPercentage;
  position?: "absolute" | "relative" | "static";
  right?: LengthPercentage;
  start?: LengthPercentage;
  top?: LengthPercentage;
  insetInline?: LengthPercentage;
  insetBlock?: LengthPercentage;
  inset?: LengthPercentage;
  width?: LengthPercentage | "auto";

  borderColor?: ColorValue;
  borderTopColor?: ColorValue;
  borderRightColor?: ColorValue;
  borderBottomColor?: ColorValue;
  borderLeftColor?: ColorValue;
  borderStyle?: BorderStyle;
  borderTopStyle?: BorderStyle;
  borderRightStyle?: BorderStyle;
  borderBottomStyle?: BorderStyle;
  borderLeftStyle?: BorderStyle;
  outlineWidth?: Length;
  outlineStyle?: BorderStyle;
  outlineColor?: ColorValue;
  outlineOffset?: Length;
  background?: BackgroundValue[];
  rotation?: number;
  scale?: [number, number];
  /** Degrees along x and y. */
  skew?: [number, number];
  /** The point transforms leave in place. @default "center" */
  transformOrigin?: string;
  /** A percentage is of the node's own size. */
  translateX?: LengthPercentage;
  translateY?: LengthPercentage;
  cornerRadius?: Length[];
  cornerSmoothing?: number;
  corner?: "cut" | "round";
  opacity?: number;
  /** Where a box inside `Text` is in its line. */
  verticalAlign?: "baseline" | "middle" | "top" | "bottom";
  /** side of the text that a box in it is on */
  float?: "left" | "right" | "none";
  /** Where a click leads, in PDF and SVG. */
  link?: string;
  /** The name of this place, for links to it. */
  anchor?: string;
  /** What it shows, for people who cannot see it. */
  alt?: string;
  zIndex?: number;
  blendMode?: BlendMode;
  isolate?: boolean;
  /** An SVG path in pixels, or a CSS shape such as `circle()`. */
  clipPath?: string;
  mask?: BackgroundValue[];
  maskMode?: "alpha" | "luminance";
  backdropFilter?: string;
  shadows?: Array<CssShadowProperties | string>;
  filters?: string[];
  gridColumnStart?: number;
  gridColumnSpan?: number;
  gridRowStart?: number;
  gridRowSpan?: number;
  /** One of the names in `.areas()` of the grid. */
  gridArea?: string;
  justifySelf?: AlignItems | "auto";
}

/** How many columns or rows to cover, without saying which. */
export type GridSpan = `span ${number}`;

function gridPlace(
  method: string,
  start: number | string,
  span: number,
): [start: number | undefined, span: number] {
  if (typeof start !== "string") return [start, span];
  const count = /^\s*span\s+(\d+)\s*$/i.exec(start)?.[1];
  if (count == null) {
    throw new Error(
      `.${method}() takes a number or for example "span 2", not ${JSON.stringify(start)}.`,
    );
  }
  return [undefined, Number(count)];
}

/**
 * Fluent API builder for layout properties
 */
export interface LayoutPropsBuilder<T, P = LayoutProps> {
  props: P;

  /** Set debug tag */
  tag(value: NonUndefined<LayoutProps["tag"]>): T;

  // methods
  /**
   * Where the lines of a wrapping row, or the rows of a grid, are when there is room left
   */
  alignContent(value: NonUndefined<LayoutProps["alignContent"]>): T;
  /** Where children are across the direction they are laid out in */
  alignItems(value: NonUndefined<LayoutProps["alignItems"]>): T;
  /** The same as `.alignItems()` of the parent, for this node alone */
  alignSelf(value: NonUndefined<LayoutProps["alignSelf"]>): T;
  /** Width divided by height, to find one from the other */
  aspectRatio(value: NonUndefined<LayoutProps["aspectRatio"]>): T;

  /**
   * Border width with CSS-like shorthand values
   * @example borderWidth(10) // all sides
   * @example borderWidth(10, 20) // top/bottom, left/right
   * @example borderWidth(10, 20, 30) // top, left/right, bottom
   * @example borderWidth(10, 20, 30, 40) // top, right, bottom, left
   */
  borderWidth(all: Length): T;
  borderWidth(topBottom: Length, leftRight: Length): T;
  borderWidth(top: Length, leftRight: Length, bottom: Length): T;
  borderWidth(top: Length, right: Length, bottom: Length, left: Length): T;

  /**
   * Border color, with the same shorthand as `borderWidth`
   * @example borderColor("red") // all sides
   * @example borderColor("red", "blue") // top/bottom, left/right
   */
  borderColor(
    top: ColorValue,
    right?: ColorValue,
    bottom?: ColorValue,
    left?: ColorValue,
  ): T;

  /**
   * Border style, with the same shorthand as `borderWidth`
   * @example borderStyle("dashed")
   * @example borderStyle("none", "none", "double") // only below
   */
  borderStyle(
    top: BorderStyle,
    right?: BorderStyle,
    bottom?: BorderStyle,
    left?: BorderStyle,
  ): T;

  /**
   * A line around the border, which takes no space
   * @example outline(2, "solid", "blue").outlineOffset(3)
   */
  outline(width: Length, style?: BorderStyle, color?: ColorValue): T;
  /** Space between the border and the outline. Negative moves it inside. */
  outlineOffset(value: Length): T;

  /** Margin with CSS-like shorthand (same pattern as borderWidth) */
  margin(all: NonUndefined<LayoutProps["margin"]>): T;
  margin(
    topBottom: NonUndefined<LayoutProps["marginTop"]>,
    leftRight: NonUndefined<LayoutProps["marginLeft"]>,
  ): T;

  margin(
    top: NonUndefined<LayoutProps["marginTop"]>,
    leftRight: NonUndefined<LayoutProps["marginRight"]>,
    bottom: NonUndefined<LayoutProps["marginBottom"]>,
  ): T;

  margin(
    top: NonUndefined<LayoutProps["marginTop"]>,
    right: NonUndefined<LayoutProps["marginRight"]>,
    bottom: NonUndefined<LayoutProps["marginBottom"]>,
    left: NonUndefined<LayoutProps["marginLeft"]>,
  ): T;

  /** Space above the node */
  marginTop(value: NonUndefined<LayoutProps["marginTop"]>): T;
  /** Space below the node */
  marginBottom(value: NonUndefined<LayoutProps["marginBottom"]>): T;
  /** Space to the left of the node */
  marginLeft(value: NonUndefined<LayoutProps["marginLeft"]>): T;
  /** Space to the right of the node */
  marginRight(value: NonUndefined<LayoutProps["marginRight"]>): T;

  /** Padding with CSS-like shorthand (same pattern as borderWidth) */
  padding(all: NonUndefined<LayoutProps["padding"]>): T;
  padding(
    topBottom: NonUndefined<LayoutProps["paddingTop"]>,
    leftRight: NonUndefined<LayoutProps["paddingLeft"]>,
  ): T;

  padding(
    top: NonUndefined<LayoutProps["paddingTop"]>,
    leftRight: NonUndefined<LayoutProps["paddingRight"]>,
    bottom: NonUndefined<LayoutProps["paddingBottom"]>,
  ): T;

  padding(
    top: NonUndefined<LayoutProps["paddingTop"]>,
    right: NonUndefined<LayoutProps["paddingRight"]>,
    bottom: NonUndefined<LayoutProps["paddingBottom"]>,
    left: NonUndefined<LayoutProps["paddingLeft"]>,
  ): T;

  /** Space inside the node, above its content */
  paddingTop(value: NonUndefined<LayoutProps["paddingTop"]>): T;
  /** Space inside the node, below its content */
  paddingBottom(value: NonUndefined<LayoutProps["paddingBottom"]>): T;
  /** Space inside the node, to the left of its content */
  paddingLeft(value: NonUndefined<LayoutProps["paddingLeft"]>): T;
  /** Space inside the node, to the right of its content */
  paddingRight(value: NonUndefined<LayoutProps["paddingRight"]>): T;

  /**
   * `none` leaves the node out. `contents` puts its children in its place.
   */
  display(value: NonUndefined<LayoutProps["display"]>): T;
  /** Share the room that is left with the other children, by this number */
  flex(value: NonUndefined<LayoutProps["flex"]>): T;
  /** The size before the node grows or shrinks */
  basis(value: NonUndefined<LayoutProps["flexBasis"]>): T;
  /** Which way children are laid out */
  flexDirection(value: NonUndefined<LayoutProps["flexDirection"]>): T;
  /**
   * Whether boxes go from left to right or from right to left, as in CSS
   * `direction`. `.flexDirection()` is for rows and columns.
   */
  direction(value: NonUndefined<LayoutProps["direction"]>): T;
  /** Space between rows */
  rowGap(value: NonUndefined<LayoutProps["rowGap"]>): T;
  /** Space between children */
  gap(value: NonUndefined<LayoutProps["gap"]>): T;
  /** Space between columns */
  columnGap(value: NonUndefined<LayoutProps["columnGap"]>): T;
  /** How much of the room that is left the node takes */
  grow(value: NonUndefined<LayoutProps["flexGrow"]>): T;
  /**
   * How much the node gives way when there is too little room. 0 keeps its size.
   */
  shrink(value: NonUndefined<LayoutProps["flexShrink"]>): T;
  /** Start a new line when children do not fit in one */
  wrap(value: NonUndefined<LayoutProps["flexWrap"]>): T;
  /** Where children are along the direction they are laid out in */
  justifyContent(value: NonUndefined<LayoutProps["justifyContent"]>): T;
  /**
   * The column to start in, and how many to cover. `"span 2"` covers two
   * wherever there is room, as in CSS.
   */
  gridColumn(
    start: NonUndefined<LayoutProps["gridColumnStart"]>,
    span?: NonUndefined<LayoutProps["gridColumnSpan"]>,
  ): T;
  gridColumn(span: GridSpan): T;
  /** The row to start in, and how many to cover, or for example `"span 2"`. */
  gridRow(
    start: NonUndefined<LayoutProps["gridRowStart"]>,
    span?: NonUndefined<LayoutProps["gridRowSpan"]>,
  ): T;
  gridRow(span: GridSpan): T;
  /** The place with this name in the `.areas()` of the grid. */
  gridArea(name: string): T;
  /** Align a child of a grid across its cell. */
  justifySelf(value: NonUndefined<LayoutProps["justifySelf"]>): T;

  // position
  /** Distance from the left, with `.position()` */
  left(value: NonUndefined<LayoutProps["left"]>): T;
  /** Distance from the right, with `.position()` */
  right(value: NonUndefined<LayoutProps["right"]>): T;
  /** Distance from the bottom, with `.position()` */
  bottom(value: NonUndefined<LayoutProps["bottom"]>): T;
  /** Distance from the top, with `.position()` */
  top(value: NonUndefined<LayoutProps["top"]>): T;
  /**
   * Distance from where text starts: the left, or the right with `.direction("rtl")`
   */
  start(value: NonUndefined<LayoutProps["start"]>): T;
  /**
   * Distance from where text ends: the right, or the left with `.direction("rtl")`
   */
  end(value: NonUndefined<LayoutProps["end"]>): T;

  /**
   * Set width and height together - height defaults to width if omitted (square)
   */
  size(
    width: NonUndefined<LayoutProps["width"]>,
    height?: NonUndefined<LayoutProps["height"]>,
  ): T;

  /** A number is pixels. A percentage is of the parent. */
  width(value: NonUndefined<LayoutProps["width"]>): T;
  /** A number is pixels. A percentage is of the parent. */
  height(value: NonUndefined<LayoutProps["height"]>): T;

  /** The node is never wider */
  maxWidth(value: NonUndefined<LayoutProps["maxWidth"]>): T;
  /** The node is never higher */
  maxHeight(value: NonUndefined<LayoutProps["maxHeight"]>): T;

  /** The node is never narrower */
  minWidth(value: NonUndefined<LayoutProps["minWidth"]>): T;
  /** The node is never lower */
  minHeight(value: NonUndefined<LayoutProps["minHeight"]>): T;

  /**
   * `absolute` takes the node out of the layout and places it in its parent. `relative` moves it from where it would be.
   */
  position(value: NonUndefined<LayoutProps["position"]>): T;
  /** Distance from all sides, with `.position()` */
  inset(value: NonUndefined<LayoutProps["inset"]>): T;
  /** Nothing is cut off by this. Use `.clipPath("inset(0)")` for that. */
  overflow(value: NonUndefined<LayoutProps["overflow"]>): T;
  /**
   * Start a page `before` or `after` this, or `avoid` splitting it over two. In
   * a box with `.columnCount()`, this is about columns instead.
   *
   * Lines, photos, boxes without children and rows of a grid or a table are
   * never split, unless they are higher than a page.
   */
  pageBreak(value: NonUndefined<LayoutProps["pageBreak"]>): T;

  /** CSS-like transforms. Percentages are of the node's own size. */
  translateX(value: LengthPercentage): T;
  /**
   * Move the node down without moving others. A percentage is of its own height.
   */
  translateY(value: LengthPercentage): T;
  /** Turn the node clockwise, in degrees, without moving others */
  rotate(value: number): T;
  /** uniform scaling */
  scale(value: number): T;
  /** separate x/y scaling */
  scale(x: number, y: number): T;
  /** Lean over by a number of degrees along x and y */
  skew(x: number, y?: number): T;
  /**
   * The point that `rotate`, `scale` and `skew` leave in place
   * @example transformOrigin("left", "top")
   * @example transformOrigin("50%", 20)
   */
  transformOrigin(x: PositionX, y?: PositionY): T;

  /**
   * Background - supports colors, gradients, images and `Noise()`. Later ones
   * are drawn over earlier ones.
   * @example .bg("red")
   * @example .bg("linear-gradient(...)")
   * @example .bg(Photo("url"))
   * @example .bg({ image: Photo("url"), size: "24px", repeat: "space" })
   */
  bg(...values: NonUndefined<LayoutProps["background"]>): T;
  /** 0 is invisible, 1 is solid */
  opacity(value: NonUndefined<LayoutProps["opacity"]>): T;
  /**
   * Where the node is in its line, for boxes inside `Text`. `baseline` puts the
   * first line of text in the box on the baseline, or the bottom of a box
   * without text. `middle` is halfway up a lowercase letter.
   * @default "baseline"
   */
  verticalAlign(value: NonUndefined<LayoutProps["verticalAlign"]>): T;
  /**
   * Put a box in a `Text` on the left or the right, and let the text flow around
   * it. It starts at the line it is in, and `.margin()` keeps the text away.
   *
   * Lines next to it are filled one by one, whatever `.textWrap()` says.
   * @example Text(Photo("lake.jpg").width(120).float("left").marginRight(12), article)
   */
  float(value: NonUndefined<LayoutProps["float"]>): T;
  /**
   * Make the whole node a link, in PDF and SVG
   * @param url `http:`, `https:`, `mailto:` or `tel:`, or `#` and the name of an
   *   `.anchor()`
   * @example Photo("logo.svg").link("https://example.com")
   */
  link(url: string): T;
  /**
   * Name this place, so that links can lead to it
   * @example Text("Prices").anchor("prices") // Link("See prices", "#prices")
   */
  anchor(name: string): T;
  /**
   * Say what the node shows, for people who cannot see it. In tagged PDFs, the
   * node becomes a figure with this text, and what is in it is left out. An empty
   * text marks decoration.
   */
  alt(text: string): T;
  /**
   * Draw over siblings with a lower value and under those with a higher one.
   * It is 0 unless set. A node always stays with its parent.
   */
  zIndex(value: number): T;
  /** Mix with what is behind the node. PDF has no `plus-lighter`. */
  blendMode(value: BlendMode): T;
  /** Keep blend modes inside the node from mixing with what is behind it */
  isolate(value?: boolean): T;
  /**
   * Show only the part inside a shape
   * @param value an SVG path in pixels from the top left, or `circle()`,
   *   `ellipse()`, `inset()`, `polygon()` or `path()` as in CSS
   * @example clipPath("circle(40% at 50% 50%)")
   */
  clipPath(value: string): T;
  /**
   * Show the node only where its mask is opaque. Takes what `bg` takes.
   * @example mask("linear-gradient(black, transparent)")
   */
  mask(...values: BackgroundValue[]): T;
  /** Mask by opacity, or by how bright the mask is */
  maskMode(value: NonUndefined<LayoutProps["maskMode"]>): T;
  /**
   * Filter what is behind the node, which shows if its background is
   * translucent. PDF and SVG files leave it out.
   * @example backdropFilter("blur(12px)")
   */
  backdropFilter(value: string): T;

  /** Corner radius: one for all, or each from the top left clockwise. */
  rounded(...values: NonUndefined<LayoutProps["cornerRadius"]>): T;
  /** Make rounded corners flow into the sides, from 0 to 1 */
  cornerSmoothing(value: NonUndefined<LayoutProps["cornerSmoothing"]>): T;
  /** Whether `.rounded()` rounds the corners or cuts them off */
  corner(value: NonUndefined<LayoutProps["corner"]>): T;

  /**
   * CSS box-shadow
   * @example .shadow("2px 2px 4px rgb(0 0 0 / 30%)")
   * @example .shadow("inset 0 0 0 2px red")
   */
  shadow(...values: NonUndefined<LayoutProps["shadows"]>): T;
  /** Blur the node, as `blur()` in CSS */
  blur(value: Length): T;
  /** 0 is black, 1 leaves it as it is */
  brightness(value: number): T;
  /** 0 is gray, 1 leaves it as it is */
  contrast(value: number): T;
  /** 0 leaves it as it is, 1 takes all color away */
  grayscale(value: number): T;
  /** Shift all colors around the color wheel, in degrees */
  hueRotate(value: number): T;
  /** 0 leaves it as it is, 1 makes it a negative */
  invert(value: number): T;
  /** 0 takes all color away, 1 leaves it as it is */
  saturate(value: number): T;
  /** 0 leaves it as it is, 1 makes it brown like an old photo */
  sepia(value: number): T;
}

/** The five prop keys a CSS box shorthand (border/margin/padding) writes to. */
interface BoxKeys {
  all: keyof LayoutProps;
  top: keyof LayoutProps;
  right: keyof LayoutProps;
  bottom: keyof LayoutProps;
  left: keyof LayoutProps;
}

const BORDER_BOX: BoxKeys = {
  all: "borderWidth",
  top: "borderTopWidth",
  right: "borderRightWidth",
  bottom: "borderBottomWidth",
  left: "borderLeftWidth",
};

const MARGIN_BOX: BoxKeys = {
  all: "margin",
  top: "marginTop",
  right: "marginRight",
  bottom: "marginBottom",
  left: "marginLeft",
};

const PADDING_BOX: BoxKeys = {
  all: "padding",
  top: "paddingTop",
  right: "paddingRight",
  bottom: "paddingBottom",
  left: "paddingLeft",
};

const COLOR_BOX: BoxKeys = {
  all: "borderColor",
  top: "borderTopColor",
  right: "borderRightColor",
  bottom: "borderBottomColor",
  left: "borderLeftColor",
};

const STYLE_BOX: BoxKeys = {
  all: "borderStyle",
  top: "borderTopStyle",
  right: "borderRightStyle",
  bottom: "borderBottomStyle",
  left: "borderLeftStyle",
};

/**
 * Apply a CSS 1–4 value box shorthand.
 *
 * With a single value the shorthand prop (`margin`/`padding`/`borderWidth`) is
 * set directly; otherwise the four sides expand by the CSS rule
 * `[top, right, bottom ?? top, left ?? right]`.
 */
function applyBoxShorthand<V>(
  props: LayoutProps,
  keys: BoxKeys,
  top: V,
  right?: V,
  bottom?: V,
  left?: V,
): void {
  const target = props as unknown as Record<keyof LayoutProps, V>;
  if (right == null && bottom == null && left == null) {
    target[keys.all] = top;
    return;
  }
  target[keys.top] = top;
  target[keys.right] = right as V;
  target[keys.bottom] = bottom ?? top;
  target[keys.left] = left ?? (right as V);
}

function clearSides(props: LayoutProps, keys: BoxKeys): void {
  for (const key of [keys.top, keys.right, keys.bottom, keys.left]) {
    delete props[key];
  }
}

/** `.direction()` took the values of `.flexDirection()` before. */
export function checkDirection(value: string, known: string[]): void {
  if (known.includes(value)) return;
  if (/^(row|column)(-reverse)?$/.test(value)) {
    throw new Error(
      `.direction() is for the direction of text in Sone 2. Use .flexDirection(${JSON.stringify(value)}).`,
    );
  }
  const values = known.map((name) => JSON.stringify(name)).join(" or ");
  throw new TypeError(
    `.direction() takes ${values}, not ${JSON.stringify(value)}.`,
  );
}

export function layoutPropsBuilder<T>(
  props: LayoutProps = {},
): LayoutPropsBuilder<T> {
  const addFilter = (value: string) => {
    if (props.filters == null) {
      props.filters = [];
    }
    props.filters.push(value);
  };

  const addBackground = (
    ...values: NonUndefined<LayoutProps["background"]>
  ) => {
    if (props.background == null) {
      props.background = [];
    }
    props.background.push(...values);
  };
  return {
    ...REMOVED_ANYWHERE,
    ...RENAMED_ANYWHERE,
    props,
    tag(value) {
      props.tag = value;
      return this as unknown as T;
    },
    alignContent(value: NonUndefined<LayoutProps["alignContent"]>): T {
      props.alignContent = value;
      return this as unknown as T;
    },
    alignItems(value: NonUndefined<LayoutProps["alignItems"]>): T {
      props.alignItems = value;
      return this as unknown as T;
    },
    alignSelf(value: NonUndefined<LayoutProps["alignSelf"]>): T {
      props.alignSelf = value;
      return this as unknown as T;
    },
    aspectRatio(value: NonUndefined<LayoutProps["aspectRatio"]>): T {
      props.aspectRatio = value;
      return this as unknown as T;
    },
    corner(value) {
      props.corner = value;
      return this as unknown as T;
    },
    borderWidth(
      top: Length,
      right?: Length,
      bottom?: Length,
      left?: Length,
    ): T {
      applyBoxShorthand(props, BORDER_BOX, top, right, bottom, left);
      return this as unknown as T;
    },
    borderColor(top, right, bottom, left): T {
      clearSides(props, COLOR_BOX);
      applyBoxShorthand(props, COLOR_BOX, top, right, bottom, left);
      return this as unknown as T;
    },
    borderStyle(top, right, bottom, left): T {
      clearSides(props, STYLE_BOX);
      applyBoxShorthand(props, STYLE_BOX, top, right, bottom, left);
      return this as unknown as T;
    },
    outline(width, style, color): T {
      props.outlineWidth = width;
      if (style != null) props.outlineStyle = style;
      if (color != null) props.outlineColor = color;
      return this as unknown as T;
    },
    outlineOffset(value): T {
      props.outlineOffset = value;
      return this as unknown as T;
    },
    margin(
      top: NonUndefined<LayoutProps["marginTop"]>,
      right?: NonUndefined<LayoutProps["marginRight"]>,
      bottom?: NonUndefined<LayoutProps["marginBottom"]>,
      left?: NonUndefined<LayoutProps["marginLeft"]>,
    ): T {
      applyBoxShorthand(props, MARGIN_BOX, top, right, bottom, left);
      return this as unknown as T;
    },
    marginTop(value: NonUndefined<LayoutProps["marginTop"]>): T {
      props.marginTop = value;
      return this as unknown as T;
    },
    marginBottom(value: NonUndefined<LayoutProps["marginBottom"]>): T {
      props.marginBottom = value;
      return this as unknown as T;
    },
    marginLeft(value: NonUndefined<LayoutProps["marginLeft"]>): T {
      props.marginLeft = value;
      return this as unknown as T;
    },
    marginRight(value: NonUndefined<LayoutProps["marginRight"]>): T {
      props.marginRight = value;
      return this as unknown as T;
    },
    padding(
      top: NonUndefined<LayoutProps["paddingTop"]>,
      right?: NonUndefined<LayoutProps["paddingRight"]>,
      bottom?: NonUndefined<LayoutProps["paddingBottom"]>,
      left?: NonUndefined<LayoutProps["paddingLeft"]>,
    ): T {
      applyBoxShorthand(props, PADDING_BOX, top, right, bottom, left);
      return this as unknown as T;
    },
    paddingTop(value: NonUndefined<LayoutProps["paddingTop"]>): T {
      props.paddingTop = value;
      return this as unknown as T;
    },
    paddingBottom(value: NonUndefined<LayoutProps["paddingBottom"]>): T {
      props.paddingBottom = value;
      return this as unknown as T;
    },
    paddingLeft(value: NonUndefined<LayoutProps["paddingLeft"]>): T {
      props.paddingLeft = value;
      return this as unknown as T;
    },
    paddingRight(value: NonUndefined<LayoutProps["paddingRight"]>): T {
      props.paddingRight = value;
      return this as unknown as T;
    },
    display(value: NonUndefined<LayoutProps["display"]>): T {
      props.display = value;
      return this as unknown as T;
    },
    flex(value: NonUndefined<LayoutProps["flex"]>): T {
      props.flex = value;
      return this as unknown as T;
    },
    basis(value: NonUndefined<LayoutProps["flexBasis"]>): T {
      props.flexBasis = value;
      return this as unknown as T;
    },
    flexDirection(value: NonUndefined<LayoutProps["flexDirection"]>): T {
      props.flexDirection = value;
      return this as unknown as T;
    },
    direction(value: NonUndefined<LayoutProps["direction"]>): T {
      checkDirection(value, ["ltr", "rtl"]);
      props.direction = value;
      return this as unknown as T;
    },
    rowGap(value: NonUndefined<LayoutProps["rowGap"]>): T {
      props.rowGap = value;
      return this as unknown as T;
    },
    gap(value: NonUndefined<LayoutProps["gap"]>): T {
      props.gap = value;
      return this as unknown as T;
    },
    columnGap(value: NonUndefined<LayoutProps["columnGap"]>): T {
      props.columnGap = value;
      return this as unknown as T;
    },
    grow(value: NonUndefined<LayoutProps["flexGrow"]>): T {
      props.flexGrow = value;
      return this as unknown as T;
    },
    shrink(value: NonUndefined<LayoutProps["flexShrink"]>): T {
      props.flexShrink = value;
      return this as unknown as T;
    },
    wrap(value: NonUndefined<LayoutProps["flexWrap"]>): T {
      props.flexWrap = value;
      return this as unknown as T;
    },
    justifyContent(value: NonUndefined<LayoutProps["justifyContent"]>): T {
      props.justifyContent = value;
      return this as unknown as T;
    },
    gridColumn(
      start: number | GridSpan,
      span: NonUndefined<LayoutProps["gridColumnSpan"]> = 1,
    ): T {
      const place = gridPlace("gridColumn", start, span);
      [props.gridColumnStart, props.gridColumnSpan] = place;
      return this as unknown as T;
    },
    gridRow(
      start: number | GridSpan,
      span: NonUndefined<LayoutProps["gridRowSpan"]> = 1,
    ): T {
      const place = gridPlace("gridRow", start, span);
      [props.gridRowStart, props.gridRowSpan] = place;
      return this as unknown as T;
    },
    gridArea(name: string): T {
      props.gridArea = name;
      return this as unknown as T;
    },
    justifySelf(value: NonUndefined<LayoutProps["justifySelf"]>): T {
      props.justifySelf = value;
      return this as unknown as T;
    },
    left(value: NonUndefined<LayoutProps["left"]>): T {
      props.left = value;
      return this as unknown as T;
    },
    right(value: NonUndefined<LayoutProps["right"]>): T {
      props.right = value;
      return this as unknown as T;
    },
    bottom(value: NonUndefined<LayoutProps["bottom"]>): T {
      props.bottom = value;
      return this as unknown as T;
    },
    top(value: NonUndefined<LayoutProps["top"]>): T {
      props.top = value;
      return this as unknown as T;
    },
    start(value: NonUndefined<LayoutProps["start"]>): T {
      props.start = value;
      return this as unknown as T;
    },
    end(value: NonUndefined<LayoutProps["end"]>): T {
      props.end = value;
      return this as unknown as T;
    },
    size(
      width: NonUndefined<LayoutProps["width"]>,
      height?: NonUndefined<LayoutProps["height"]>,
    ): T {
      props.width = width;
      props.height = height == null ? width : height;
      return this as unknown as T;
    },
    width(value: NonUndefined<LayoutProps["width"]>): T {
      props.width = value;
      return this as unknown as T;
    },
    height(value: NonUndefined<LayoutProps["height"]>): T {
      props.height = value;
      return this as unknown as T;
    },
    maxWidth(value: NonUndefined<LayoutProps["maxWidth"]>): T {
      props.maxWidth = value;
      return this as unknown as T;
    },
    maxHeight(value: NonUndefined<LayoutProps["maxHeight"]>): T {
      props.maxHeight = value;
      return this as unknown as T;
    },
    minWidth(value: NonUndefined<LayoutProps["minWidth"]>): T {
      props.minWidth = value;
      return this as unknown as T;
    },
    minHeight(value: NonUndefined<LayoutProps["minHeight"]>): T {
      props.minHeight = value;
      return this as unknown as T;
    },
    position(value: NonUndefined<LayoutProps["position"]>): T {
      props.position = value;
      return this as unknown as T;
    },
    inset(value: NonUndefined<LayoutProps["inset"]>): T {
      props.inset = value;
      return this as unknown as T;
    },
    overflow(value: NonUndefined<LayoutProps["overflow"]>): T {
      props.overflow = value;
      return this as unknown as T;
    },
    pageBreak(value: NonUndefined<LayoutProps["pageBreak"]>): T {
      props.pageBreak = value;
      return this as unknown as T;
    },
    rotate(value: number): T {
      props.rotation = value;
      return this as unknown as T;
    },
    scale(x: number, y?: number): T {
      props.scale = [x, y ?? x];
      return this as unknown as T;
    },
    skew(x: number, y = 0): T {
      props.skew = [x, y];
      return this as unknown as T;
    },
    transformOrigin(x, y = "center"): T {
      props.transformOrigin = positionOf(x, y);
      return this as unknown as T;
    },
    translateX(value) {
      props.translateX = value;
      return this as unknown as T;
    },
    translateY(value) {
      props.translateY = value;
      return this as unknown as T;
    },
    bg(...values: NonUndefined<LayoutProps["background"]>): T {
      addBackground(...values);
      return this as unknown as T;
    },
    opacity(value: number): T {
      props.opacity = value;
      return this as unknown as T;
    },
    float(value): T {
      props.float = value;
      return this as unknown as T;
    },
    verticalAlign(value): T {
      props.verticalAlign = value;
      return this as unknown as T;
    },
    link(url): T {
      props.link = checkLink(url);
      return this as unknown as T;
    },
    anchor(name): T {
      if (typeof name !== "string" || name === "") {
        throw new TypeError("An anchor needs a name.");
      }
      props.anchor = name;
      return this as unknown as T;
    },
    alt(text): T {
      props.alt = text;
      return this as unknown as T;
    },
    zIndex(value: number): T {
      props.zIndex = value;
      return this as unknown as T;
    },
    blendMode(value): T {
      props.blendMode = value;
      return this as unknown as T;
    },
    isolate(value = true): T {
      props.isolate = value;
      return this as unknown as T;
    },
    clipPath(value: string): T {
      props.clipPath = value;
      return this as unknown as T;
    },
    mask(...values): T {
      props.mask = [...(props.mask ?? []), ...values];
      return this as unknown as T;
    },
    maskMode(value): T {
      props.maskMode = value;
      return this as unknown as T;
    },
    backdropFilter(value: string): T {
      props.backdropFilter = value;
      return this as unknown as T;
    },
    rounded(...values: NonUndefined<LayoutProps["cornerRadius"]>): T {
      props.cornerRadius = values;
      return this as unknown as T;
    },
    cornerSmoothing(value: number): T {
      props.cornerSmoothing = value;
      return this as unknown as T;
    },
    shadow(...values: NonUndefined<LayoutProps["shadows"]>): T {
      if (props.shadows == null) {
        props.shadows = [];
      }
      props.shadows.push(...values);
      return this as unknown as T;
    },
    blur(value: Length): T {
      addFilter(`blur(${value})`);
      return this as unknown as T;
    },
    brightness(value: number): T {
      addFilter(`brightness(${value})`);
      return this as unknown as T;
    },
    contrast(value: number): T {
      addFilter(`contrast(${value})`);
      return this as unknown as T;
    },
    grayscale(value: number): T {
      addFilter(`grayscale(${value})`);
      return this as unknown as T;
    },
    hueRotate(value: number): T {
      addFilter(`hue-rotate(${value})`);
      return this as unknown as T;
    },
    invert(value: number): T {
      addFilter(`invert(${value})`);
      return this as unknown as T;
    },
    saturate(value: number): T {
      addFilter(`saturate(${value})`);
      return this as unknown as T;
    },
    sepia(value: number): T {
      addFilter(`sepia(${value})`);
      return this as unknown as T;
    },
  };
}
