import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import { Font, Photo, sone } from "../../src/index.ts";
import { pixelsOf } from "../fixtures/pixels.ts";

const RED = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#f00"/></svg>`;

test.each([
  [
    "base64",
    `data:image/svg+xml;base64,${Buffer.from(RED).toString("base64")}`,
  ],
  ["escaped", `data:image/svg+xml,${encodeURIComponent(RED)}`],
  [
    "with only what must be escaped",
    `data:image/svg+xml;utf8,${RED.replace("#", "%23")}`,
  ],
])("a photo can be a data: URL, %s", async (_, url) => {
  const at = await pixelsOf(sone(Photo(url).size(10)));
  expect(at(5, 5)).toEqual([255, 0, 0, 255]);
});

test("so can a font", async () => {
  const file = new URL(
    "../fixtures/fonts/GeistMono-Regular.ttf",
    import.meta.url,
  );
  const bytes = await readFile(file);
  await Font.load("Inline", `data:font/ttf;base64,${bytes.toString("base64")}`);
  expect(Font.has("Inline")).toBe(true);
});
