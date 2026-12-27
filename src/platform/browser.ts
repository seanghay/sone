/** Browsers, where bundlers replace the URL of `sone.wasm` with that of a copy. */
import { fetchBytes } from "../bytes.ts";
import { noNativeEngine, type Platform } from "./types.ts";

export const platform: Platform = {
  async readFile(src) {
    if (src instanceof URL && src.protocol === "file:") {
      throw new Error("file: URLs are only supported on Node.js");
    }
    // A bare string is a URL relative to the document.
    return fetchBytes(src);
  },
  loadNative: noNativeEngine,
  async readWasm() {
    const { href } = new URL("../../prebuilt/sone.wasm", import.meta.url);
    // Vite before version 8 does not replace it in development, but moves this
    // code to node_modules/.vite/deps.
    return href.replace(/\/node_modules\/(?=prebuilt\/)/, "$&sone/");
  },
};
