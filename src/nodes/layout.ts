/**
 * Properties every node has: size, spacing, position, borders and effects.
 */
import type { colors } from "../css/colors.ts";
import type { GradientNode } from "../css/gradient.ts";
import type { CssShadowProperties } from "../css/shadow.ts";
import type { Length, LengthPercentage } from "../css/units.ts";
import type { PhotoNode } from "./photo.ts";

/**
 * Utility type to ensure non-undefined values
 */
export type NonUndefined<T> = T extends undefined ? never : T;

/**
 * Color values - predefined color names or CSS color strings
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
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "space-between"
  | "space-around"
  | "space-evenly";

export type AlignItems =
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "baseline";

export type JustifyContent =
  | "flex-start"
  | "flex-end"
  | "center"
  | "space-between"
  | "space-around"
  | "space-evenly";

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
  boxSizing?: "border-box" | "content-box";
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
  /** Page breaking hint — only meaningful when pageHeight is set in render config */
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
  background?: Array<ColorValue | PhotoNode | GradientNode>;
  rotation?: number;
  scale?: [number, number];
  /** A percentage is of the node's own size. */
  translateX?: LengthPercentage;
  translateY?: LengthPercentage;
  cornerRadius?: Length[];
  cornerSmoothing?: number;
  corner?: "cut" | "round";
  opacity?: number;
  shadows?: Array<CssShadowProperties | string>;
  filters?: string[];
  gridColumnStart?: number;
  gridColumnSpan?: number;
  gridRowStart?: number;
  gridRowSpan?: number;
}

/**
 * Fluent API builder for layout properties
 */
export interface LayoutPropsBuilder<T, P = LayoutProps> {
  props: P;

  /** Apply multiple properties at once */
  apply(value: LayoutProps): T;
  /** Set debug tag */
  tag(value: NonUndefined<LayoutProps["tag"]>): T;

  // methods
  alignContent(value: NonUndefined<LayoutProps["alignContent"]>): T;
  alignItems(value: NonUndefined<LayoutProps["alignItems"]>): T;
  alignSelf(value: NonUndefined<LayoutProps["alignSelf"]>): T;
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

  borderColor(value: NonUndefined<LayoutProps["borderColor"]>): T;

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

  marginTop(value: NonUndefined<LayoutProps["marginTop"]>): T;
  marginBottom(value: NonUndefined<LayoutProps["marginBottom"]>): T;
  marginLeft(value: NonUndefined<LayoutProps["marginLeft"]>): T;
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

  paddingTop(value: NonUndefined<LayoutProps["paddingTop"]>): T;
  paddingBottom(value: NonUndefined<LayoutProps["paddingBottom"]>): T;
  paddingLeft(value: NonUndefined<LayoutProps["paddingLeft"]>): T;
  paddingRight(value: NonUndefined<LayoutProps["paddingRight"]>): T;

  boxSizing(value: NonUndefined<LayoutProps["boxSizing"]>): T;
  display(value: NonUndefined<LayoutProps["display"]>): T;
  flex(value: NonUndefined<LayoutProps["flex"]>): T;
  basis(value: NonUndefined<LayoutProps["flexBasis"]>): T;
  flexDirection(value: NonUndefined<LayoutProps["flexDirection"]>): T;
  /** Text/box writing direction (CSS `direction`: `"ltr"` | `"rtl"`). */
  direction(value: NonUndefined<LayoutProps["direction"]>): T;
  rowGap(value: NonUndefined<LayoutProps["rowGap"]>): T;
  gap(value: NonUndefined<LayoutProps["gap"]>): T;
  columnGap(value: NonUndefined<LayoutProps["columnGap"]>): T;
  grow(value: NonUndefined<LayoutProps["flexGrow"]>): T;
  shrink(value: NonUndefined<LayoutProps["flexShrink"]>): T;
  wrap(value: NonUndefined<LayoutProps["flexWrap"]>): T;
  justifyContent(value: NonUndefined<LayoutProps["justifyContent"]>): T;
  gridColumn(
    start: NonUndefined<LayoutProps["gridColumnStart"]>,
    span?: NonUndefined<LayoutProps["gridColumnSpan"]>,
  ): T;
  gridRow(
    start: NonUndefined<LayoutProps["gridRowStart"]>,
    span?: NonUndefined<LayoutProps["gridRowSpan"]>,
  ): T;

  // position
  left(value: NonUndefined<LayoutProps["left"]>): T;
  right(value: NonUndefined<LayoutProps["right"]>): T;
  bottom(value: NonUndefined<LayoutProps["bottom"]>): T;
  top(value: NonUndefined<LayoutProps["top"]>): T;
  start(value: NonUndefined<LayoutProps["start"]>): T;
  end(value: NonUndefined<LayoutProps["end"]>): T;

  /**
   * Set width and height together - height defaults to width if omitted (square)
   */
  size(
    width: NonUndefined<LayoutProps["width"]>,
    height?: NonUndefined<LayoutProps["height"]>,
  ): T;

  width(value: NonUndefined<LayoutProps["width"]>): T;
  height(value: NonUndefined<LayoutProps["height"]>): T;

  maxWidth(value: NonUndefined<LayoutProps["maxWidth"]>): T;
  maxHeight(value: NonUndefined<LayoutProps["maxHeight"]>): T;

  minWidth(value: NonUndefined<LayoutProps["minWidth"]>): T;
  minHeight(value: NonUndefined<LayoutProps["minHeight"]>): T;

  position(value: NonUndefined<LayoutProps["position"]>): T;
  inset(value: NonUndefined<LayoutProps["inset"]>): T;
  overflow(value: NonUndefined<LayoutProps["overflow"]>): T;
  pageBreak(value: NonUndefined<LayoutProps["pageBreak"]>): T;

  /** CSS-like transforms. Percentages are of the node's own size. */
  translateX(value: LengthPercentage): T;
  translateY(value: LengthPercentage): T;
  /** @param value rotation in degrees */
  rotate(value: number): T;
  /** uniform scaling */
  scale(value: number): T;
  /** separate x/y scaling */
  scale(x: number, y: number): T;

  /**
   * Background - supports colors, gradients, images
   * @example .bg("red")
   * @example .bg("linear-gradient(...)")
   * @example .bg(Photo("url"))
   */
  bg(...values: NonUndefined<LayoutProps["background"]>): T;
  background(...values: NonUndefined<LayoutProps["background"]>): T;
  opacity(value: NonUndefined<LayoutProps["opacity"]>): T;

  // border radius
  rounded(...values: NonUndefined<LayoutProps["cornerRadius"]>): T;
  borderRadius(...values: NonUndefined<LayoutProps["cornerRadius"]>): T;
  borderSmoothing(value: NonUndefined<LayoutProps["cornerSmoothing"]>): T;

  cornerRadius(...values: NonUndefined<LayoutProps["cornerRadius"]>): T;
  cornerSmoothing(value: NonUndefined<LayoutProps["cornerSmoothing"]>): T;
  corner(value: NonUndefined<LayoutProps["corner"]>): T;

  /**
   * CSS box-shadow
   * @example .shadow("2px 2px 4px rgb(0 0 0 / 30%)")
   * @example .shadow("inset 0 0 0 2px red")
   */
  shadow(...values: NonUndefined<LayoutProps["shadows"]>): T;
  /** @param value strength of the blur, as in CSS `blur()` */
  blur(value: Length): T;
  /** @param value 1.0 = normal, 2.0 = twice as bright */
  brightness(value: number): T;
  /** @param value 1.0 = normal */
  contrast(value: number): T;
  /** @param value 0.0 to 1.0 */
  grayscale(value: number): T;
  /** @param value hue rotation in degrees */
  hueRotate(value: number): T;
  /** @param value 0.0 to 1.0 */
  invert(value: number): T;
  /** @param value 1.0 = normal */
  saturate(value: number): T;
  /** @param value 0.0 to 1.0 */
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
    props,
    tag(value) {
      props.tag = value;
      return this as unknown as T;
    },
    apply(value) {
      Object.assign(props, value);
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
    borderColor(value: NonUndefined<LayoutProps["borderColor"]>): T {
      props.borderColor = value;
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
    boxSizing(value: NonUndefined<LayoutProps["boxSizing"]>): T {
      props.boxSizing = value;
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
      start: NonUndefined<LayoutProps["gridColumnStart"]>,
      span: NonUndefined<LayoutProps["gridColumnSpan"]> = 1,
    ): T {
      props.gridColumnStart = start;
      props.gridColumnSpan = span;
      return this as unknown as T;
    },
    gridRow(
      start: NonUndefined<LayoutProps["gridRowStart"]>,
      span: NonUndefined<LayoutProps["gridRowSpan"]> = 1,
    ): T {
      props.gridRowStart = start;
      props.gridRowSpan = span;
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
    background(...values: NonUndefined<LayoutProps["background"]>): T {
      addBackground(...values);
      return this as unknown as T;
    },
    opacity(value: number): T {
      props.opacity = value;
      return this as unknown as T;
    },
    borderRadius(...values: NonUndefined<LayoutProps["cornerRadius"]>): T {
      props.cornerRadius = values;
      return this as unknown as T;
    },
    borderSmoothing(value: number): T {
      props.cornerSmoothing = value;
      return this as unknown as T;
    },
    rounded(...values: NonUndefined<LayoutProps["cornerRadius"]>): T {
      props.cornerRadius = values;
      return this as unknown as T;
    },
    cornerRadius(...values: NonUndefined<LayoutProps["cornerRadius"]>): T {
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
