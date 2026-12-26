import { expect, test } from "vitest";
import { SoneImage } from "../../src/canvas/image.ts";
import { ready } from "../../src/engine/load.ts";

const MAX_SVG_SIDE = 8192;

function svg(attrs: string): Uint8Array {
  return new TextEncoder().encode(
    `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}><rect width="10" height="10"/></svg>`,
  );
}

test("SVG raster size is clamped so a tiny document cannot force a huge allocation", async () => {
  await ready();

  // A ~100-byte document declaring 60000x60000 would ask for ~14 GB unclamped.
  const huge = SoneImage.decode(svg('width="60000" height="60000"'));
  expect(huge.width).toBeLessThanOrEqual(MAX_SVG_SIDE);
  expect(huge.height).toBeLessThanOrEqual(MAX_SVG_SIDE);
  // Aspect ratio is preserved (square stays square).
  expect(huge.width).toBe(huge.height);
  huge.delete();

  // viewBox is subject to the same bound.
  const hugeViewBox = SoneImage.decode(svg('viewBox="0 0 50000 25000"'));
  expect(hugeViewBox.width).toBeLessThanOrEqual(MAX_SVG_SIDE);
  expect(hugeViewBox.height).toBeLessThanOrEqual(MAX_SVG_SIDE);
  hugeViewBox.delete();
});

test("normal-sized SVG is rasterized at its declared size", async () => {
  await ready();
  const normal = SoneImage.decode(svg('width="200" height="120"'));
  expect(normal.width).toBe(200);
  expect(normal.height).toBe(120);
  normal.delete();
});

const parse = (content: string) =>
  SoneImage.decode(
    new TextEncoder().encode(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100">${content}</svg>`,
    ),
  );

test("SVGs that are nested too deeply are refused", async () => {
  await ready();
  const nested = (levels: number) =>
    "<g>".repeat(levels) + "</g>".repeat(levels);
  expect(parse(nested(150)).width).toBe(100);
  // This used to end the whole process.
  expect(() => parse(nested(100_000))).toThrow("nested too deeply");
});

test("SVGs whose elements multiply are refused", async () => {
  await ready();
  // Each group shows the one before ten times: a billion shapes in 1 KB.
  let groups = '<g id="g0"><rect width="9" height="9"/></g>';
  for (let i = 1; i <= 9; i++) {
    const use = `<use xlink:href="#g${i - 1}"/>`.repeat(10);
    groups += `<g id="g${i}">${use}</g>`;
  }
  const started = performance.now();
  expect(() => parse(`<defs>${groups}</defs><use xlink:href="#g9"/>`)).toThrow(
    "too complex",
  );
  expect(performance.now() - started).toBeLessThan(1000);
  // Sharing something many times is fine.
  const icon = '<g id="a"><rect width="9" height="9"/></g>';
  const uses = '<use xlink:href="#a"/>'.repeat(5000);
  expect(parse(icon + uses).width).toBe(100);
});
