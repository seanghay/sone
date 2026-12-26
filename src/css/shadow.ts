/** A shadow as an object. CSS text such as `"0 1px 3px red"` works too. */
export interface CssShadowProperties {
  inset?: boolean;
  offsetX: number;
  offsetY: number;
  blurRadius?: number;
  spreadRadius?: number;
  color?: string;
}
