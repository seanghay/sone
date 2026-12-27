/**
 * Reads fonts and images, from the file system or with `fetch`.
 */

import { dataBytes, fetchBytes } from "../bytes.ts";
import { SoneImage } from "../canvas/image.ts";
import { type FontRegistry, SoneFontError } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";
import { platform } from "../platform/node.ts";

/** A font file: a path, a URL, or its bytes. */
export type FontData = string | URL | Uint8Array | ArrayBuffer;

/** A font file that does not say itself what weight or style it is. */
export interface FontFile {
  src: FontData;
  /** 1 to 1000, where 400 is normal and 700 bold */
  weight?: number | "normal" | "bold";
  style?: "normal" | "italic" | "oblique";
  /**
   * The only characters to use it for, as in CSS. Others come from the other files
   * of the family, or from the next font.
   * @example "U+17E0-17E9" // Khmer digits
   * @example "U+0-FF, U+2000-206F"
   */
  unicodeRange?: string;
}

/** The file of a font family, or all of them. */
export type FontSource = FontData | FontFile | Array<FontData | FontFile>;

const isHttp = (src: string) => /^https?:\/\//i.test(src);

/** Read bytes from an `http(s)` or `data:` URL, or what else the platform can read. */
async function readBytes(src: string | URL): Promise<Uint8Array> {
  const url = String(src);
  if (isHttp(url)) return fetchBytes(src);
  return dataBytes(url) ?? platform.readFile(src);
}

const isData = (source: unknown): source is FontData =>
  typeof source === "string" ||
  source instanceof Uint8Array ||
  source instanceof ArrayBuffer ||
  source instanceof URL;

async function readFont(source: FontData): Promise<Uint8Array> {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return readBytes(source);
}

/** What `FontRegistry.register()` takes after the name. */
async function loadFont(
  name: string,
  file: FontData | FontFile,
): Promise<
  [bytes: Uint8Array, weight?: number, style?: string, range?: string]
> {
  if (isData(file)) return [await readFont(file)];
  const fail = (reason: string) =>
    new SoneFontError(
      `Cannot load a font file of ${JSON.stringify(name)}. ${reason}`,
    );
  if (!isData(file?.src)) {
    throw fail("It must be a path, a URL or bytes, or have one as its `src`.");
  }
  const { src, style, weight: given, unicodeRange: range } = file;
  const weight = given === "normal" ? 400 : given === "bold" ? 700 : given;
  if (
    weight != null &&
    !(Number.isInteger(weight) && weight >= 1 && weight <= 1000)
  ) {
    throw fail(
      `Its weight must be "normal", "bold" or a whole number from 1 to 1000, not ${JSON.stringify(given)}.`,
    );
  }
  if (style != null && !["normal", "italic", "oblique"].includes(style)) {
    throw fail(
      `Its style must be "normal", "italic" or "oblique", not ${JSON.stringify(style)}.`,
    );
  }
  if (range != null && (typeof range !== "string" || range.trim() === "")) {
    throw fail(
      `Its unicodeRange must be like "U+17E0-17E9, U+30-39", not ${JSON.stringify(range)}.`,
    );
  }
  return [await readFont(src), weight, style, range];
}

/** Load fonts into `registry`, in the order given. */
export async function loadFonts(
  registry: FontRegistry,
  sources: Record<string, FontSource>,
): Promise<void> {
  await ready();
  const loaded = await Promise.all(
    Object.entries(sources).map(
      async ([name, source]) =>
        [
          name,
          await Promise.all(
            [source].flat().map((file) => loadFont(name, file)),
          ),
        ] as const,
    ),
  );
  for (const [name, files] of loaded) {
    for (const file of files) await registry.register(name, ...file);
  }
}

export async function loadImage(src: string | Uint8Array): Promise<SoneImage> {
  return SoneImage.decode(typeof src === "string" ? await readBytes(src) : src);
}
