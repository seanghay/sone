/**
 * CSS lengths. The engine reads every unit but `em` and `rem`, which depend on
 * the text size around them and are turned into pixels here.
 */
import { engine } from "../engine/load.ts";

export type LengthUnit =
  | "px"
  | "mm"
  | "cm"
  | "in"
  | "pt"
  | "pc"
  | "Q"
  | "em"
  | "rem";

/**
 * Pixels as a number, or a CSS length. 1in is 96px.
 * @example 12, "4mm", "1.5em", "calc(1in - 4px)"
 */
export type Length = number | `${number}${LengthUnit}` | `calc(${string})`;

/** A length that does not depend on any text. */
export type AbsoluteLength =
  | number
  | `${number}${Exclude<LengthUnit, "em" | "rem">}`
  | `calc(${string})`;

/** A length, or a share of the parent. @example "50%", "calc(100% - 20px)" */
export type LengthPercentage = Length | `${number}%`;

/**
 * What a plain number stands for, such as the 12 of `.padding(12)`: a CSS unit,
 * or this many pixels.
 */
export type Unit = Exclude<LengthUnit, "em" | "rem"> | number;

/** How many pixels a plain number of 1 is. Needs a loaded engine. */
export function pixelsPer(unit: Unit = 1): number {
  const pixels = typeof unit === "number" ? unit : UNITS[unit];
  if (pixels > 0 && pixels < Number.POSITIVE_INFINITY) return pixels;
  const names = Object.keys(UNITS).join(", ");
  throw new Error(
    `Invalid unit ${JSON.stringify(unit)}. It is one of ${names}, or a number of pixels.`,
  );
}

/** Keep in step with `css/length.rs`. */
const UNITS: Record<Exclude<Unit, number>, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  Q: 96 / 101.6,
};

const RELATIVE = /(^|[^\w.#%])(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+)(r?em)\b/gi;

/** Replace every `em` and `rem` in a CSS value by pixels. */
export function toPixels(value: string, em: number, rem: number): string {
  if (!/em\b/i.test(value)) return value;
  return value.replace(
    RELATIVE,
    (_, before: string, amount: string, unit: string) => {
      const size = unit.toLowerCase() === "em" ? em : rem;
      return `${before}${Number(amount) * size}px`;
    },
  );
}

/** A length in pixels, with percentages of `basis`. Throws on anything else. */
export function lengthOf(value: number | string, basis = 0): number {
  if (typeof value === "number") return value;
  const [px, percent] = engine().parseLength(value);
  return px + percent * basis;
}

/** Pixels, or the value as it is when it depends on the parent. */
export function absolute<T>(value: T): T | number {
  if (typeof value !== "string" || value === "auto") return value;
  const [px, percent] = engine().parseLength(value);
  return percent === 0 ? px : value;
}
