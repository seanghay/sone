/**
 * The platform differences Sone has: how bytes are read (file system or
 * `fetch`) and what byte type is handed back.
 */

import { SoneImage } from "../canvas/image.ts";
import type { FontRegistry } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";

/** A file path or URL, several of them for one family, or font bytes. */
export type FontSource = string | string[] | Uint8Array | ArrayBuffer | URL;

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

/** Resolve any accepted font source to raw bytes. */
async function loadFontBytes(source: FontSource): Promise<Uint8Array[]> {
  if (source instanceof Uint8Array) return [source];
  if (source instanceof ArrayBuffer) return [new Uint8Array(source)];
  if (source instanceof URL) return [await readUrl(source)];
  if (Array.isArray(source)) {
    const all = await Promise.all(source.map((entry) => loadFontBytes(entry)));
    return all.flat();
  }
  return [await readBytes(source)];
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
      async ([name, source]) => [name, await loadFontBytes(source)] as const,
    ),
  );
  for (const [name, files] of loaded) {
    for (const bytes of files) await registry.register(name, bytes);
  }
}

export async function loadImage(src: string | Uint8Array): Promise<SoneImage> {
  return SoneImage.decode(typeof src === "string" ? await readBytes(src) : src);
}
