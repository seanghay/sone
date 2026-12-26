import { expect, test } from "vitest";
import { Column, Font, sone, Text } from "../../src/index.ts";

// Sone bundles no fonts and never uses system fonts. vitest isolates test
// files, so resetting the registry here does not affect the others.

test("text without a registered font fails with an actionable error", async () => {
  Font.reset();
  await expect(sone(Text("hello").size(20)).png()).rejects.toThrow(
    /Font\.load/,
  );
});

test("a document without text needs no font", async () => {
  Font.reset();
  const png = await sone(Column().size(20, 20).bg("red")).png();
  expect(png.length).toBeGreaterThan(0);
});
