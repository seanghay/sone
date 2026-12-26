import { colors } from "./colors.ts";

/** A length in a gradient, such as `10px` or `50%`. */
export interface GradientLength {
  type: string;
  value: string;
}

export interface ColorStop {
  type: "hex" | "literal" | "rgb" | "rgba" | "hsl" | "hsla" | "var";
  value: string | string[];
  length?: GradientLength;
  length2?: GradientLength;
}

export interface DirectionalNode {
  type: "directional";
  value: string;
}

export interface AngularNode {
  type: "angular";
  value: string;
  unit?: string;
}

interface GradientBase {
  colorStops: ColorStop[];
}

export interface LinearGradientNode extends GradientBase {
  type: "linear-gradient" | "repeating-linear-gradient";
  orientation?: DirectionalNode | AngularNode;
}

export interface RadialGradientNode extends GradientBase {
  type: "radial-gradient" | "repeating-radial-gradient";
  orientation?: object[];
}

export interface ConicGradientNode extends GradientBase {
  type: "conic-gradient" | "repeating-conic-gradient";
  orientation?: object;
}

/** A parsed CSS gradient, in the shape the `gradient-parser` package uses. */
export type GradientNode =
  | LinearGradientNode
  | RadialGradientNode
  | ConicGradientNode;

const REGEX_COLOR_RGB = /^rgb\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3})\)$/;

const REGEX_COLOR_RGBA =
  /^rgba\((\d{1,3}),\s*(\d{1,3}),\s*(\d{1,3}),\s*(\d*(?:\.\d+)?)\)$/;

const REGEX_COLOR_HSL =
  /^hsl\(\s*(\d+)\s*,\s*(\d*(?:\.\d+)?%)\s*,\s*(\d*(?:\.\d+)?%)\)$/;

const REGEX_COLOR_HSLA =
  /^hsla\((\d+),\s*([\d.]+)%,\s*([\d.]+)%,\s*(\d*(?:\.\d+)?)\)$/;

const REGEX_COLOR_HEX = /^#([a-f0-9]{3,4}|[a-f0-9]{4}(?:[a-f0-9]{2}){1,2})\b$/i;

/**
 * Check if string is a valid CSS color value
 * @param value - string to test
 * @returns true if valid color, false otherwise
 * @example isColor("red") // true
 * @example isColor("#ff0000") // true
 * @example isColor("linear-gradient(...)") // false
 */
export function isColor(value: string): boolean {
  if (value === "transparent") return true;
  if (value in colors) return true;
  return (
    REGEX_COLOR_RGB.test(value) ||
    REGEX_COLOR_RGBA.test(value) ||
    REGEX_COLOR_HSL.test(value) ||
    REGEX_COLOR_HSLA.test(value) ||
    REGEX_COLOR_HEX.test(value)
  );
}
