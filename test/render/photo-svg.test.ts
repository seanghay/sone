import { expect, test } from "vitest";
import { Photo, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

test("an SVG is drawn with its gradients", async () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="10">
    <defs><linearGradient id="a"><stop stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient></defs>
    <rect width="100" height="10" fill="url(#a)"/>
  </svg>`;
  const at = await pixelsOf(sone(Photo(Buffer.from(svg)).size(100, 10)));
  const [left, middle, right] = [at(1, 5), at(50, 5), at(98, 5)];
  expect(left[0]).toBeGreaterThan(240);
  expect(left[2]).toBeLessThan(15);
  expect(Math.abs(middle[0] - middle[2])).toBeLessThan(10);
  expect(right[0]).toBeLessThan(15);
  expect(right[2]).toBeGreaterThan(240);
});
