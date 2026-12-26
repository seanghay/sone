/**
 * What the engine promises beyond correct drawing: isolation, safety and bounded
 * memory. Runs on the native addon, or on WebAssembly with `SONE_ENGINE=wasm`.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import {
  Column,
  Font,
  Photo,
  render,
  type SoneCanvas,
  sone,
  Text,
} from "../../src/index.ts";
import { registerTestFonts } from "../fixtures/fonts.ts";

const fontPath = (name: string) =>
  fileURLToPath(new URL(`../fixtures/fonts/${name}`, import.meta.url));

const document = () =>
  Column(
    Text("Sone engine").size(24).weight("bold"),
    Text("ភាសាខ្មែរ").size(18).color("crimson"),
  )
    .padding(20)
    .bg("white")
    .width(320);

const isWasm = process.env.SONE_ENGINE === "wasm";

describe("engine", () => {
  test("off-thread export matches synchronous export", async () => {
    const canvas = await render<SoneCanvas>(document());
    for (const format of ["png", "jpg", "webp", "raw", "svg"] as const) {
      // Skia numbers SVG clip and gradient ids from a process-wide counter.
      const normalize = (bytes: Uint8Array) =>
        format === "svg"
          ? Buffer.from(bytes).toString().replace(/_\d+/g, "")
          : Buffer.from(bytes).toString("latin1");
      const sync = normalize(canvas.toBuffer(format));
      const threaded = normalize(await canvas.toBufferAsync(format));
      expect(threaded === sync, format).toBe(true);
    }
  });

  test("concurrent renders do not affect each other", async () => {
    const expected = await sone(document()).png();
    const all = await Promise.all(
      Array.from({ length: 24 }, () => sone(document()).png()),
    );
    for (const png of all) expect(Buffer.from(png).equals(expected)).toBe(true);
  });

  // WebAssembly has no threads to move the work to.
  test.skipIf(isWasm)("export leaves the event loop free", async () => {
    const canvas = await render<SoneCanvas>(document());
    let turns = 0;
    const timer = setInterval(() => turns++, 1);
    await canvas.toBufferAsync("webp", { density: 8, quality: 0.9 });
    clearInterval(timer);
    expect(turns).toBeGreaterThan(3);
  });

  test("rejects an unknown format instead of crashing", async () => {
    const canvas = await render<SoneCanvas>(document());
    expect(() => canvas.toBuffer("bmp" as never)).toThrow(/format/);
    await expect(canvas.toBufferAsync("bmp" as never)).rejects.toThrow(
      /format/,
    );
  });

  test("an oversized export throws instead of aborting", async () => {
    const canvas = await render<SoneCanvas>(document());
    await expect(canvas.toBufferAsync("png", { density: 1e6 })).rejects.toThrow(
      /surface/,
    );
  });

  test("an SVG image cannot read local files", async () => {
    const target = fileURLToPath(
      new URL("../fixtures/images/kouprey.jpg", import.meta.url),
    );
    const svg = (href: string) =>
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="40"><image width="40" height="40" xlink:href="${href}"/></svg>`,
      );
    const draw = (href: string) => sone(Photo(svg(href)).size(40, 40)).raw();
    for (const href of [target, `file://${target}`]) {
      const pixels = await draw(href);
      expect(pixels.every((byte) => byte === 0)).toBe(true);
    }
  });

  test("uses registered fonts only, never system fonts", async () => {
    Font.reset();
    try {
      await Font.load(
        "Geist",
        new Uint8Array(await readFile(fontPath("GeistMono-Regular.ttf"))),
      );
      // None of these scripts is covered by GeistMono, and every desktop system
      // has fonts for them, so a fallback would embed a second font.
      const pdf = Buffer.from(
        await sone(
          Text("Latin 漢字 ខ្មែរ العربية 😀").font("Arial", "Geist"),
        ).pdf(),
      ).toString("latin1");
      const names = [...pdf.matchAll(/\/FontName\s*\/(\S+)/g)].map((m) => m[1]);
      expect(names.length).toBeGreaterThan(0);
      for (const name of names) expect(name).toMatch(/GeistMono/);
    } finally {
      Font.reset();
      for (const [family, file] of (await import("../fixtures/fonts.ts"))
        .TEST_FONTS) {
        await Font.load(family, new Uint8Array(await readFile(fontPath(file))));
      }
    }
  });

  test("repeated exports do not grow memory without bound", async () => {
    await registerTestFonts();
    const run = async (count: number) => {
      for (let i = 0; i < count; i++) {
        await sone(document()).png({ density: 3 });
      }
    };
    await run(60);
    const before = process.memoryUsage().rss;
    await run(400);
    const grownMb = (process.memoryUsage().rss - before) / 1024 / 1024;
    // Each export rasterizes about 1.5 MB, so leaking them all would add ~600.
    expect(grownMb).toBeLessThan(200);
  }, 60_000);
});
