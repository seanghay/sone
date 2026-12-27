import type { NativeEngine } from "../engine/types.ts";

/** `native` is a Node.js addon; `wasm` runs everywhere. */
export type Engine = "native" | "wasm";

/**
 * What differs between runtimes. Each has a file in this folder, and `#platform`
 * in package.json's "imports" picks one. Bundlers therefore see only the code for
 * their target, with the engine's files named so that they can find them.
 */
export interface Platform {
  /** Read a path or a URL that is not `http(s)`. */
  readFile(src: string | URL): Promise<Uint8Array>;
  /**
   * The native engine, or nothing to use WebAssembly.
   * @param requested what `configureSkia()` was given
   */
  loadNative(requested?: Engine): NativeEngine | undefined;
  /** `sone.wasm`, or its URL. */
  readWasm(): Promise<Uint8Array | WebAssembly.Module | string>;
}

export const noNativeEngine = (requested?: Engine): undefined => {
  if (requested === "native") {
    throw new Error("Sone's native engine only runs on Node.js.");
  }
};
