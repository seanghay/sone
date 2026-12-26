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
  /** Color space to mix in, such as `oklab` or `hsl longer hue`. */
  interpolation?: string;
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

/** Whether a paint is a gradient rather than a color. */
export const isGradient = (value: string): boolean =>
  /gradient\s*\(/i.test(value);
