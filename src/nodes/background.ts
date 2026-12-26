/**
 * What fills a box: colors, gradients, photos and noise.
 */
import type { GradientNode } from "../css/gradient.ts";
import type { Length, LengthPercentage } from "../css/units.ts";
import type { ColorValue } from "./layout.ts";
import type { PhotoNode } from "./photo.ts";

export interface NoiseOptions {
  /**
   * How fine the grain is, from about 0.01 for clouds to 1 for sand. Two
   * numbers are for across and down.
   * @default 0.8
   */
  frequency?: number | [x: number, y: number];
  /** Layers of ever finer detail, from 1 to 10. @default 3 */
  octaves?: number;
  /** Another number gives another pattern. @default 0 */
  seed?: number;
  /** @default "black" */
  color?: ColorValue;
  /** How strong the grain is, from 0 to 1. @default 0.15 */
  opacity?: number;
  /** Veins as in marble or smoke, instead of even grain. */
  turbulence?: boolean;
}

export interface NoiseNode extends NoiseOptions {
  type: "noise";
}

/**
 * Grain for backgrounds and masks. The same options always give the same grain.
 * @example Column().size(400).bg("#e8dcc8", Noise({ opacity: 0.2 }))
 */
export function Noise(options: NoiseOptions = {}): NoiseNode {
  return { ...options, type: "noise" };
}

type Repeat = "repeat" | "no-repeat" | "space" | "round";

/** A color, a CSS gradient, a photo or noise. */
export type PaintValue = ColorValue | GradientNode | PhotoNode | NoiseNode;

/** An image in a background, with the parts of CSS `background` as fields. */
export interface PlacedBackground {
  image: PaintValue;
  /**
   * The width, or the width and height as in `"50% 20px"`. `auto` is a photo's
   * own size. Without a size the image fills the box.
   */
  size?: "cover" | "contain" | "auto" | LengthPercentage | (string & {});
  /**
   * @default "left top"
   * @example "center", "right 10px bottom 10px"
   */
  position?: Length | (string & {});
  /**
   * `space` and `round` only draw whole images. Two values are for across and
   * down.
   * @default "repeat"
   */
  repeat?: Repeat | "repeat-x" | "repeat-y" | `${Repeat} ${Repeat}`;
}

export type BackgroundValue = PaintValue | PlacedBackground;
