const isNode = typeof process !== "undefined" && process.versions?.node != null;

/**
 * What a `data:` URL contains, or nothing if it is another one. `fetch` cannot
 * read them everywhere, and browsers can forbid it.
 */
export function dataBytes(src: string): Uint8Array | undefined {
  const start = /^data:([^,]*),/i.exec(src);
  if (start == null) return;
  const body = src.slice(start[0].length);
  if (/;\s*base64\s*$/i.test(start[1])) {
    const binary = atob(body.includes("%") ? decodeURIComponent(body) : body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  }
  const text = new TextEncoder().encode(body);
  const bytes = new Uint8Array(text.length);
  let length = 0;
  for (let i = 0; i < text.length; i++) {
    const code = String.fromCharCode(...text.subarray(i + 1, i + 3));
    if (text[i] === 0x25 && /^[\da-f]{2}$/i.test(code)) {
      bytes[length++] = Number.parseInt(code, 16);
      i += 2;
    } else {
      bytes[length++] = text[i];
    }
  }
  return bytes.subarray(0, length);
}

export async function fetchBytes(src: string | URL): Promise<Uint8Array> {
  const response = await fetch(src);
  if (!response.ok) {
    throw new Error(`Failed to fetch ${String(src)} (HTTP ${response.status})`);
  }
  return new Uint8Array(await response.arrayBuffer());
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
