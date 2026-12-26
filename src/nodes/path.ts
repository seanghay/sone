/**
 * SVG paths.
 */
import type { Length } from "../css/units.ts";
import {
  type ColorValue,
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";

/**
 * SVG path drawing properties
 */
export interface PathProps extends LayoutProps {
  /** SVG path data @example "M10,10 L20,20 Z" */
  d: string;
  /** path bounding box [left, top, right, bottom] (computed) */
  bounds?: number[];
  /** outline color */
  stroke?: ColorValue;
  strokeWidth?: Length;
  strokeLineCap?: "butt" | "round" | "square";
  strokeLineJoin?: "bevel" | "miter" | "round";
  strokeMiterLimit?: number;
  /** dash pattern @example [5, 5] = 5px dash, 5px gap */
  strokeDashArray?: Length[];
  strokeDashOffset?: Length;
  /** fill color */
  fill?: ColorValue;
  /** @param value 0.0 to 1.0 */
  fillOpacity?: number;
  fillRule?: "evenodd" | "nonzero";
  /** uniform scaling of the path */
  scalePath?: number;
}

export interface PathPropsBuilder<T> extends LayoutPropsBuilder<T, PathProps> {
  stroke(value: NonUndefined<PathProps["stroke"]>): T;
  strokeWidth(value: NonUndefined<PathProps["strokeWidth"]>): T;
  strokeLineCap(value: NonUndefined<PathProps["strokeLineCap"]>): T;
  strokeLineJoin(value: NonUndefined<PathProps["strokeLineJoin"]>): T;
  strokeMiterLimit(value: NonUndefined<PathProps["strokeMiterLimit"]>): T;
  strokeDashArray(...values: NonUndefined<PathProps["strokeDashArray"]>): T;
  strokeDashOffset(value: NonUndefined<PathProps["strokeDashOffset"]>): T;
  fill(value: NonUndefined<PathProps["fill"]>): T;
  fillOpacity(value: NonUndefined<PathProps["fillOpacity"]>): T;
  fillRule(value: NonUndefined<PathProps["fillRule"]>): T;
  scalePath(value: NonUndefined<PathProps["scalePath"]>): T;
}

/**
 * SVG path drawing node
 */
export interface PathNode extends PathPropsBuilder<PathNode> {
  id: number;
  type: "path";
}

export function pathPropsBuilder<T>(props: PathProps): PathPropsBuilder<T> {
  return {
    ...layoutPropsBuilder(props),
    props,
    stroke(value: NonUndefined<PathProps["stroke"]>): T {
      props.stroke = value;
      return this as unknown as T;
    },
    strokeWidth(value: NonUndefined<PathProps["strokeWidth"]>): T {
      props.strokeWidth = value;
      return this as unknown as T;
    },
    strokeLineCap(value: NonUndefined<PathProps["strokeLineCap"]>): T {
      props.strokeLineCap = value;
      return this as unknown as T;
    },
    strokeLineJoin(value: NonUndefined<PathProps["strokeLineJoin"]>): T {
      props.strokeLineJoin = value;
      return this as unknown as T;
    },
    strokeMiterLimit(value: NonUndefined<PathProps["strokeMiterLimit"]>): T {
      props.strokeMiterLimit = value;
      return this as unknown as T;
    },
    strokeDashArray(...values: NonUndefined<PathProps["strokeDashArray"]>): T {
      props.strokeDashArray = values;
      return this as unknown as T;
    },
    strokeDashOffset(value: NonUndefined<PathProps["strokeDashOffset"]>): T {
      props.strokeDashOffset = value;
      return this as unknown as T;
    },
    fill(value: NonUndefined<PathProps["fill"]>): T {
      props.fill = value;
      return this as unknown as T;
    },
    fillOpacity(value: NonUndefined<PathProps["fillOpacity"]>): T {
      props.fillOpacity = value;
      return this as unknown as T;
    },
    fillRule(value: NonUndefined<PathProps["fillRule"]>): T {
      props.fillRule = value;
      return this as unknown as T;
    },
    scalePath(value: NonUndefined<PathProps["scalePath"]>): T {
      props.scalePath = value;
      return this as unknown as T;
    },
  };
}

/**
 * Creates an SVG path drawing node
 * @param d - SVG path data string
 * @example Path("M10,10 L50,50 Z").fill("red").stroke("black").strokeWidth(2)
 */
export function Path(d: string): PathNode {
  const props: PathProps = { d };
  return {
    id: -1,
    type: "path",
    ...pathPropsBuilder(props),
    props,
  };
}
