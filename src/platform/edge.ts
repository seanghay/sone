import { noNativeEngine, type Platform } from "./types.ts";

/** A runtime without files that gets the engine as a compiled module. */
export const edge = (wasm: WebAssembly.Module): Platform => ({
  async readFile(src) {
    throw new Error(
      `Cannot read ${JSON.stringify(String(src))}: there are no files here. Give a URL that starts with https://, or the bytes.`,
    );
  },
  loadNative: noNativeEngine,
  readWasm: async () => wasm,
});
