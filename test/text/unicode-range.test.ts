import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  Column,
  createSone,
  type FontSource,
  type SoneNode,
  Text,
} from "../../src/index.ts";

const path = (file: string) =>
  fileURLToPath(new URL(`../fixtures/fonts/${file}`, import.meta.url));
const KHMER = path("NotoSansKhmer.ttf");
const MOUL = path("Moul-Regular.ttf");
const MONO = path("GeistMono-Regular.ttf");
const BOLD = path("GeistMono-Bold.ttf");
const DIGITS = "U+17E0-17E9";

const text = (words: string, font = "Own") => Text(words).font(font).size(30);

/** What is drawn with these fonts, and how high it is. */
async function draw(node: SoneNode, fonts: Record<string, FontSource>) {
  const own = await createSone({ fonts });
  const { height, width } = await own(node).canvas();
  const pixels = await own(node).raw();
  own.dispose();
  return {
    pixels: createHash("sha1").update(pixels).digest("hex"),
    width,
    height,
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("unicodeRange", () => {
  const own = { Own: [KHMER, { src: MOUL, unicodeRange: DIGITS }] };

  test("a file is used for its characters only", async () => {
    const digits = await draw(text("២១"), own);
    const moul = await draw(text("២១"), { Own: MOUL });
    const khmer = await draw(text("២១"), { Own: KHMER });
    expect(digits.width).toBe(moul.width);
    expect(digits.width).not.toBe(khmer.width);

    const word = await draw(text("ខែ"), own);
    expect(word).toEqual(await draw(text("ខែ"), { Own: KHMER }));
    expect(warn).not.toHaveBeenCalled();
  });

  test("the order of the files does not matter", async () => {
    const mixed = text("ថ្ងៃទី ២១ ខែ ១២");
    const other = { Own: [{ src: MOUL, unicodeRange: DIGITS }, KHMER] };
    expect(await draw(mixed, own)).toEqual(await draw(mixed, other));
  });

  test("lines are as high as the font for everything else", async () => {
    const { height } = await draw(text("ខែ"), { Own: KHMER });
    expect((await draw(text("ខែ"), own)).height).toBe(height);
    const fixed = (words: string) => text(words).lineHeight(1.5);
    expect((await draw(fixed("២១"), own)).height).toBe(45);
  });

  test("the baseline is the same as beside another font", async () => {
    const stack = Text("ខែ ២១").font("Khmer", "Moul").size(30);
    const files = { Khmer: KHMER, Moul: MOUL };
    const { height } = await draw(stack, files);
    const mixed = await draw(text("ខែ ២១"), own);
    expect(mixed.height).toBeGreaterThanOrEqual(height);
  });

  test("files can share a range, for their weights", async () => {
    const ascii = "U+0-7F";
    const fonts = {
      Own: [
        KHMER,
        { src: MONO, unicodeRange: ascii },
        { src: BOLD, unicodeRange: ascii },
      ],
    };
    for (const weight of [400, 700]) {
      const node = text("Hamburg").weight(weight).lineHeight(1.5);
      const plain = { Own: [MONO, BOLD] };
      expect((await draw(node, fonts)).width).toBe(
        (await draw(node, plain)).width,
      );
    }
    const bold = await draw(text("Ham").weight(700).lineHeight(1.5), fonts);
    const regular = await draw(text("Ham").lineHeight(1.5), fonts);
    expect(bold.pixels).not.toBe(regular.pixels);
    expect(warn).not.toHaveBeenCalled();
  });

  test("other fonts come first when they are asked for", async () => {
    const fonts = { Mono: MONO, Moul: { src: MOUL, unicodeRange: DIGITS } };
    const node = Text("12 ២១").font("Mono", "Moul").size(30);
    const whole = { Mono: MONO, Moul: MOUL };
    const [{ width, height }, usual] = await Promise.all([
      draw(node, fonts),
      draw(node, whole),
    ]);
    // Hinting looks at the other letters of a font, so pixels can differ.
    expect([width, height]).toEqual([usual.width, usual.height]);
  });

  test("what no font has is still reported", async () => {
    await draw(text("ខ"), { Own: { src: MOUL, unicodeRange: DIGITS } });
    expect(String(warn.mock.calls[0]?.[0])).toContain("has ខ");
  });

  test("it can be loaded and unloaded as any other", async () => {
    const fonts = await createSone();
    await fonts.fonts.load("Own", KHMER);
    await fonts.fonts.load("Own", { src: MOUL, unicodeRange: DIGITS });
    expect(fonts.fonts.has("Own")).toBe(true);
    const both = (await fonts(text("២១")).canvas()).width;
    fonts.fonts.unload("Own");
    expect(fonts.fonts.has("Own")).toBe(false);
    await fonts.fonts.load("Own", KHMER);
    expect((await fonts(text("២១")).canvas()).width).not.toBe(both);
    fonts.dispose();
  });

  test("lists, single characters and wildcards work", async () => {
    const moul = await draw(text("២១"), { Own: MOUL });
    for (const unicodeRange of ["U+17e2, U+17E1", "U+17E?", "u+17??,U+20"]) {
      const fonts = { Own: [KHMER, { src: MOUL, unicodeRange }] };
      expect((await draw(text("២១"), fonts)).width).toBe(moul.width);
    }
  });

  test("mistakes are errors", async () => {
    const load = (unicodeRange: unknown) =>
      createSone({
        fonts: { Own: { src: MOUL, unicodeRange: unicodeRange as string } },
      });
    for (const bad of ["17E0-17E9", "U+17E9-17E0", "", "digits", 5]) {
      await expect(load(bad)).rejects.toThrow(/unicodeRange must be like/);
    }
    await expect(load("U+41-5A, U+E000")).resolves.toBeDefined();
    await expect(load("U+E000")).rejects.toThrow(
      "It has none of the characters in its unicodeRange.",
    );
  });

  test("PDFs can still be read", async () => {
    const sone = await createSone({ fonts: own });
    const bytes = await sone(Column(text("ខែ ២១"))).pdf();
    expect(bytes.length).toBeGreaterThan(1000);
    sone.dispose();
  });
});
