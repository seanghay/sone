import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  Column,
  createSone,
  type FontSource,
  Span,
  sone,
  Text,
} from "../../src/index.ts";

const path = (file: string) =>
  fileURLToPath(new URL(`../fixtures/fonts/${file}`, import.meta.url));
const REGULAR = path("GeistMono-Regular.ttf");
const BOLD = path("GeistMono-Bold.ttf");

type Look = { weight?: number | string; style?: "italic" | "oblique" };

/** What some text looks like in a family with these files. */
async function draw(source: FontSource, look: Look = {}, words = "Hamburg") {
  const own = await createSone({ fonts: { Mono: source } });
  const { weight = 400, style = "normal" } = look;
  const text = Text(words).font("Mono").size(30).weight(weight).style(style);
  const pixels = await own(text).raw();
  own.dispose();
  return createHash("sha1").update(pixels).digest("hex");
}

/** A TTF that says it has another weight, as some bold files do. */
async function mislabelled(file: string, weight: number) {
  const bytes = new Uint8Array(await readFile(file));
  const view = new DataView(bytes.buffer);
  for (let at = 12; at < 12 + view.getUint16(4) * 16; at += 16) {
    if (new TextDecoder().decode(bytes.subarray(at, at + 4)) !== "OS/2")
      continue;
    const table = view.getUint32(at + 8);
    view.setUint16(table + 4, weight);
    view.setUint16(table + 62, 0x40);
    return bytes;
  }
  throw new Error("No OS/2 table");
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());
const warnings = () =>
  warn.mock.calls.map((call: unknown[]) => String(call[0]));

describe("font files", () => {
  test("each is used for its own weight, whatever the order", async () => {
    const regular = await draw(REGULAR);
    const bold = await draw(BOLD, { weight: 700 });
    expect(regular).not.toBe(bold);
    for (const files of [
      [REGULAR, BOLD],
      [BOLD, REGULAR],
      [await readFile(REGULAR), { src: await readFile(BOLD) }],
      [new URL(`file://${REGULAR}`), BOLD],
    ]) {
      expect(await draw(files)).toBe(regular);
      expect(await draw(files, { weight: "bold" })).toBe(bold);
    }
    expect(warnings()).toEqual([]);
  });

  test("a weight corrects a file that is wrong about its own", async () => {
    const bold = await draw(BOLD, { weight: 700 });
    const src = await mislabelled(BOLD, 400);
    // Skia finds two regular files and thickens the first.
    const made = await draw([REGULAR, src], { weight: 700 });
    expect(made).not.toBe(bold);
    expect(warnings()).toEqual([expect.stringContaining("weight 700")]);
    warn.mockClear();
    for (const weight of [700, "bold"] as const) {
      const files = [REGULAR, { src, weight }];
      expect(await draw(files, { weight: 700 })).toBe(bold);
      expect(await draw(files)).toBe(await draw(REGULAR));
    }
    expect(warnings()).toEqual([]);
  });

  test("files in WOFF2 can be corrected too", async () => {
    const src = path("GeistMono-Bold-subset.woff2");
    const files = [REGULAR, { src, weight: 300 }];
    expect(await draw(files, { weight: 300 }, "Sone")).toBe(
      await draw(src, { weight: 700 }, "Sone"),
    );
  });

  test("a style says which file is italic", async () => {
    const bold = await draw(BOLD, { weight: 700 });
    for (const style of ["italic", "oblique"] as const) {
      const files = [REGULAR, { src: BOLD, weight: 400, style }];
      expect(await draw(files)).toBe(await draw(REGULAR));
      expect(await draw(files, { style: "italic" })).toBe(bold);
      expect(await draw(files, { style: "oblique" })).toBe(bold);
    }
    expect(warnings()).toEqual([]);
  });

  test("corrected files are written to PDFs", async () => {
    const own = await createSone({
      fonts: { Mono: [REGULAR, { src: BOLD, weight: 900 }] },
    });
    const node = Text("a ", Span("b").weight(900)).font("Mono");
    const pdf = Buffer.from(await own(node).pdf()).toString("latin1");
    expect(pdf).toContain("GeistMono-Bold");
    expect(pdf).toContain("GeistMono-Regular");
    own.dispose();
  });

  test("refuses what it cannot do", async () => {
    const khmer = path("NotoSansKhmer.ttf");
    for (const [source, message] of [
      [{ src: khmer, weight: 700 }, /every weight from 100 to 900, so leave/],
      [{ src: REGULAR, weight: 0 }, /whole number from 1 to 1000, not 0/],
      [{ src: REGULAR, weight: "heavy" }, /not "heavy"/],
      [{ src: REGULAR, style: "bold" }, /not "bold"/],
      [{ path: REGULAR }, /`src`/],
      [[REGULAR, null], /`src`/],
      [[REGULAR, new Uint8Array(20)], /Failed to parse font/],
    ] as [FontSource, RegExp][]) {
      const loading = createSone({ fonts: { Mono: source } });
      await expect(loading).rejects.toThrow(message);
      await expect(loading).rejects.toThrow('a font file of "Mono"');
    }
  });
});

describe("fonts without a file for a style", () => {
  test("say so once", async () => {
    const own = await createSone({ fonts: { Mono: REGULAR } });
    const node = (weight: number) => Text("Some words").weight(weight);
    await own(node(500)).png();
    expect(warnings()).toEqual([]);
    await own(node(700)).png();
    await own(node(700)).png();
    await own(Column(node(700).size(20), node(700).size(40))).png();
    expect(warnings()).toEqual([
      expect.stringContaining(
        '[sone] "Mono" has no font file for weight 700, so its letters for 400 are made thicker.',
      ),
    ]);
    await own(node(900)).png();
    expect(warnings()).toHaveLength(2);
    own.dispose();
  });

  test("say so for italic and oblique", async () => {
    await draw(REGULAR, { style: "italic" });
    expect(warnings().join()).toContain("its letters are slanted instead");
    warn.mockClear();
    const upright = await draw(REGULAR);
    expect(await draw(REGULAR, { style: "oblique" })).toBe(upright);
    expect(warnings().join()).toContain("its letters stay upright instead");
  });

  test("are named as they were loaded, also if they were not asked for", async () => {
    const own = await createSone({
      fonts: { Mono: [REGULAR, BOLD], Titles: path("Moul-Regular.ttf") },
    });
    await own(Text("Bold").font("Mono").weight(700)).png();
    expect(warnings()).toEqual([]);
    await own(Text("Bold ភាសា").font("Mono").weight(700)).png();
    expect(warnings()).toEqual([
      expect.stringContaining('"Titles" has no font file for weight 700'),
    ]);
    own.dispose();
  });

  test("do not matter where there is nothing to see", async () => {
    await draw(REGULAR, { weight: 700 }, "  ");
    expect(warnings()).toEqual([]);
  });

  test("variable fonts have every weight they say", async () => {
    await sone(Text("ភាសា").font("NotoSansKhmer").weight(900)).png();
    expect(warnings()).toEqual([]);
  });
});

describe("characters that no loaded font has", () => {
  test("are named once, in the order of the text", async () => {
    const own = await createSone({ fonts: { Mono: REGULAR } });
    const node = () => Column(Text("Up ក and ខ, ក"), Text("ខគ"));
    await own(node()).png();
    await own(node()).png();
    expect(warnings()).toEqual([
      "[sone] None of the loaded fonts has ក ខ គ, so an empty box is drawn instead. Sone never uses system fonts: load one that has it with Font.load().",
    ]);
    await own(Text("ឃ").writingMode("vertical-rl")).pdf();
    expect(warnings()).toHaveLength(2);
    expect(warnings()[1]).toContain("has ឃ,");
    own.dispose();
  });

  test("are not all listed", async () => {
    const letters = Array.from({ length: 14 }, (_, i) =>
      String.fromCodePoint(0x1780 + i),
    );
    await draw(REGULAR, {}, letters.join(""));
    expect(warnings().join()).toContain("ញ and 4 more, so");
  });

  test("do not count if they are invisible or in another font", async () => {
    await draw(REGULAR, {}, "a\u200bb\u200dc\u00add\ufeff\ne\tf\u2060");
    expect(warnings()).toEqual([]);
    const own = await createSone({
      fonts: { Mono: REGULAR, Khmer: path("NotoSansKhmer.ttf") },
    });
    await own(Text("ភាសា\u200bខ្មែរ and English").font("Mono")).png();
    expect(warnings()).toEqual([]);
    own.dispose();
  });
});
