import { readFile } from "node:fs/promises";
import { expect, test } from "vitest";
import {
  Column,
  createSone,
  Font,
  List,
  ListItem,
  type SoneNode,
  Span,
  sone,
  Text,
  TextDefault,
} from "../../src/index.ts";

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

test("text in a font that is not loaded is an error, wherever it is set", async () => {
  const file = new URL(
    "../fixtures/fonts/GeistMono-Regular.ttf",
    import.meta.url,
  );
  const own = await createSone({ fonts: { Mono: await readFile(file) } });
  const typo = "Mnoo";
  for (const node of [
    Text("a").font(typo),
    Text("a").font("Mono", typo),
    Text("a ", Span("b").font(typo)),
    Text("a ", Column(Text("b").font(typo))),
    TextDefault(Column(Text("a"))).font(typo),
    List(ListItem(Text("a"))).listStyle(Span("{}.").font(typo)),
    List(ListItem(Text("a"))).listStyle(() => Span("-").font(typo)),
  ] as SoneNode[]) {
    await expect(own(node).png()).rejects.toThrow(
      'Text uses a font that is not loaded: "Mnoo". Loaded: "Mono". Load every font with Font.load(name, source)',
    );
  }
  const pages = { pageHeight: 100, footer: Text("1").font(typo) };
  await expect(own(Column().height(10), pages).pdf()).rejects.toThrow(typo);
  await expect(own(Text("a").font("A", "B")).png()).rejects.toThrow(
    'fonts that are not loaded: "A", "B"',
  );

  // Generic names mean the first one, and what no text uses does not matter.
  await own(Text("a").font("Mono", "sans-serif")).png();
  await own(TextDefault(Column(Text("a").font("Mono"))).font(typo)).png();
  own.fonts.unload("Mono");
  await expect(own(Text("a").font("Mono")).png()).rejects.toThrow(
    'not loaded: "Mono". No fonts are loaded.',
  );
  own.dispose();
});
