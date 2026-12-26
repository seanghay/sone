import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, test } from "vitest";
import { loadWasm } from "../../src/engine/wasm.ts";
import { Column, configureSkia, Font, sone, Text } from "../../src/index.ts";

const file = (path: string) => new URL(`../../${path}`, import.meta.url);

describe.skipIf(!existsSync(file("prebuilt/sone.wasm")))("sone.wasm", () => {
  test("loads from a compiled module, as edge runtimes need", async () => {
    const binary = await readFile(file("prebuilt/sone.wasm"));
    const engine = await loadWasm(new WebAssembly.Module(binary));
    expect(engine.pathBounds("M1 2L3 4")).toEqual([1, 2, 3, 4]);
  });

  test("a module that is not the engine fails instead of hanging", async () => {
    const empty = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]);
    await expect(loadWasm(new WebAssembly.Module(empty))).rejects.toThrow();
  });
});

test("WOFF2 fonts render like the TTF they were made from", async () => {
  await Font.load(
    "Ttf",
    await readFile(file("test/fixtures/fonts/GeistMono-Bold.ttf")),
  );
  await Font.load(
    "Woff2",
    await readFile(file("test/fixtures/fonts/GeistMono-Bold-subset.woff2")),
  );
  const draw = (family: string) =>
    sone(Column(Text("Sone").font(family).size(24)).bg("white")).png();
  expect(await draw("Woff2")).toEqual(await draw("Ttf"));
});

test("the engine cannot be configured once it is loaded", async () => {
  await sone(Column().size(1, 1)).png();
  expect(() => configureSkia({ engine: "wasm" })).toThrow(/before the first/);
});
