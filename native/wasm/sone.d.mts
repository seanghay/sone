/** Emscripten's module factory. The JS and WASM are built by `build:wasm`. */
export default function createSone(
  options?: Record<string, unknown>,
): Promise<unknown>;
