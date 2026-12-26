/**
 * The platform differences Sone has: how bytes are read (file system or
 * `fetch`) and what byte type is handed back.
 */

import { SoneImage } from "../canvas/image.ts";
import { type FontRegistry, SoneFontError } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";

/** A font file: a path, a URL, or its bytes. */
export type FontData = string | URL | Uint8Array | ArrayBuffer;

/** A font file that does not say itself what weight or style it is. */
export interface FontFile {
  src: FontData;
  /** 1 to 1000, where 400 is normal and 700 bold */
  weight?: number | "normal" | "bold";
  style?: "normal" | "italic" | "oblique";
}

/** The file of a font family, or all of them. */
export type FontSource = FontData | FontFile | Array<FontData | FontFile>;

// ── Platform detection ──────────────────────────────────────────────────────

const isNode = typeof process !== "undefined" && process.versions?.node != null;

const isHttp = (src: string) => /^https?:\/\//.test(src);

async function fetchBytes(src: string | URL): Promise<Uint8Array> {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${String(src)} (HTTP ${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function readFileBytes(src: string | URL): Promise<Uint8Array> {
  const { readFile } = await import(/* @vite-ignore */ "node:fs/promises");
  return new Uint8Array(await readFile(src));
}

/** Read bytes from a file path (Node) or an `http(s)` URL string. */
function readBytes(src: string): Promise<Uint8Array> {
  if (isHttp(src)) return fetchBytes(src);
  if (isNode) return readFileBytes(src);
  // In the browser a bare string is a URL relative to the document.
  return fetchBytes(src);
}

/** Read bytes from a `URL`, honouring `file:` on Node. */
function readUrl(url: URL): Promise<Uint8Array> {
  if (url.protocol === "file:") {
    if (isNode) return readFileBytes(url);
    throw new Error("file: URLs are only supported on Node.js");
  }
  return fetchBytes(url);
}

const isData = (source: unknown): source is FontData =>
  typeof source === "string" ||
  source instanceof Uint8Array ||
  source instanceof ArrayBuffer ||
  source instanceof URL;

async function readFont(source: FontData): Promise<Uint8Array> {
  if (source instanceof Uint8Array) return source;
  if (source instanceof ArrayBuffer) return new Uint8Array(source);
  return source instanceof URL ? readUrl(source) : readBytes(source);
}

/** What `FontRegistry.register()` takes after the name. */
async function loadFont(
  name: string,
  file: FontData | FontFile,
): Promise<[bytes: Uint8Array, weight?: number, style?: string]> {
  if (isData(file)) return [await readFont(file)];
  const fail = (reason: string) =>
    new SoneFontError(
      `Cannot load a font file of ${JSON.stringify(name)}. ${reason}`,
    );
  if (!isData(file?.src)) {
    throw fail("It must be a path, a URL or bytes, or have one as its `src`.");
  }
  const { src, style, weight: given } = file;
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
  return [await readFont(src), weight, style];
}

/** Node preserves its historical `Buffer` output; other runtimes get bytes. */
const NodeBuffer = (
  globalThis as { Buffer?: typeof import("node:buffer").Buffer }
).Buffer;

/** Wrap encoded output in the platform's preferred byte type. */
export const wrap = (bytes: Uint8Array): Uint8Array => {
  if (!isNode || NodeBuffer == null) return bytes;
  // Nothing else refers to this buffer, so adopt it rather than copying what
  // may be several megabytes.
  return NodeBuffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
};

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
