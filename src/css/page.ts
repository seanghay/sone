/**
 * Sizes of pages, as in the `size` of a CSS `@page` rule.
 */
import { type AbsoluteLength, lengthOf } from "./units.ts";

/** Width and height in millimetres. */
const PAPER = {
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210],
  B4: [250, 353],
  B5: [176, 250],
  "JIS-B4": [257, 364],
  "JIS-B5": [182, 257],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  Ledger: [279.4, 431.8],
} as const;

/** The papers of `@page` in CSS. */
export type PaperName = keyof typeof PAPER;

/**
 * A paper size, upright unless it is `landscape`, or a width and height.
 * @example "A4", "Letter landscape", { width: "100mm", height: "150mm" }
 */
export type PageSize =
  | PaperName
  | `${PaperName} ${"portrait" | "landscape"}`
  | { width: AbsoluteLength; height: AbsoluteLength };

/**
 * Width and height in pixels, which are whole ones for papers. `scale` is how
 * many a plain number stands for. Needs a loaded engine.
 */
export function pageSize(
  page: PageSize,
  scale = 1,
): [width: number, height: number] {
  if (typeof page === "object" && page != null) {
    // Without one of them, it is none.
    const side = (value: AbsoluteLength = 0) =>
      typeof value === "number" ? value * scale : lengthOf(value);
    const size = [side(page.width), side(page.height)];
    if (size.every((side) => side > 0 && side < Number.POSITIVE_INFINITY)) {
      return size as [number, number];
    }
  } else if (typeof page === "string") {
    const [name, turn = "portrait", ...rest] = page
      .toLowerCase()
      .trim()
      .split(/\s+/);
    const paper = Object.entries(PAPER).find(
      ([known]) => known.toLowerCase() === name,
    );
    const isTurn = turn === "portrait" || turn === "landscape";
    if (paper != null && isTurn && rest.length === 0) {
      const [width, height] = paper[1].map((mm) =>
        Math.round((mm / 25.4) * 96),
      );
      return turn === "landscape" ? [height, width] : [width, height];
    }
  }
  throw new Error(
    `Invalid page ${JSON.stringify(page)}. It is one of ${Object.keys(PAPER).join(", ")}, which "landscape" can follow, or { width, height }.`,
  );
}
