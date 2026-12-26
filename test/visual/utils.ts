import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  ColumnNode,
  SoneCanvas,
  SoneNode,
  TextNode,
} from "../../src/index.ts";
import { Column, render, sone, Text } from "../../src/index.ts";
import { registerTestFonts } from "../fixtures/fonts.ts";

// So that a scene can also be run on its own, with `npx tsx`.
await registerTestFonts();

export const relative = (p: string) =>
  fileURLToPath(new URL(p, import.meta.url));

/** Where scenes write. `scripts/visual.ts` compares it with `expected/`. */
export const ACTUAL = relative("./actual/");

export async function save(name: string, data: Uint8Array | string) {
  await fs.mkdir(ACTUAL, { recursive: true });
  await fs.writeFile(path.join(ACTUAL, name), data);
}

/**
 * Save a node as a JPG named after its scene. Large photos take a lower
 * `quality`, as every version of a file stays in the git history.
 */
export async function writeCanvasToFile(
  root: SoneNode,
  url: string,
  quality?: number,
) {
  const { canvas } = await sone(root).canvasWithMetadata();
  const { name } = path.parse(fileURLToPath(url));
  await save(`${name}.jpg`, canvas.toBuffer("jpg", { density: 2, quality }));
}

/**
 * Minimal drawing surface for the bbox-overlay debug scripts. It collects boxes
 * and labels into a Sone node, which `done()` draws on top of the canvas.
 */
export function createOverlay(canvas: SoneCanvas) {
  const items: SoneNode[] = [];
  const place = (node: ColumnNode | TextNode, x: number, y: number) =>
    items.push(node.position("absolute").left(x).top(y));

  return {
    fillRect(x: number, y: number, w: number, h: number, color: string) {
      place(Column().size(w, h).bg(color), x, y);
    },
    strokeRect(
      x: number,
      y: number,
      w: number,
      h: number,
      color: string,
      width = 1,
    ) {
      const box = Column().size(w + width, h + width);
      box.borderWidth(width).borderColor(color);
      place(box, x - width / 2, y - width / 2);
    },
    /** Every glyph of the label font is 0.6em wide. */
    measureText: (text: string, size: number) => text.length * size * 0.6,
    /** `baselineY` is the alphabetic baseline, as in Canvas2D's `fillText`. */
    fillText(
      text: string,
      x: number,
      baselineY: number,
      color: string,
      size: number,
    ) {
      const label = Text(text).font("GeistMono").size(size).weight(700);
      // GeistMono's ascent is 1.005em.
      place(label.color(color).nowrap(), x, baselineY - size * 1.005);
    },
    /** Draw everything collected. */
    async done() {
      const { width, height } = canvas;
      const overlay = await render(Column(...items).size(width, height));
      canvas.add(overlay.picture());
    },
  };
}
