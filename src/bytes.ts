const isNode = typeof process !== "undefined" && process.versions?.node != null;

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
