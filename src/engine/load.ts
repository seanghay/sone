/**
 * Engine lifecycle.
 *
 * The engine loads asynchronously, but some of Sone is synchronous, such as
 * `canvas.toBuffer()` and `SoneImage.decode()`. `ready()` bridges that: rendering
 * and font loading await it once, and every synchronous call happens after that,
 * so `engine()` is always safe by then.
 */

// The build replaces this with `#platform`; see src/platform/types.ts.
import { platform } from "../platform/node.ts";
import type { Engine } from "../platform/types.ts";
import type { NativeEngine } from "./types.ts";
import type { WasmSource } from "./wasm.ts";

let instance: NativeEngine | null = null;
let pending: Promise<NativeEngine> | null = null;
let wasmFile: WasmSource | undefined;
let requested: Engine | undefined;

/**
 * Choose how the engine loads. Must be called before the first render or
 * `Font.load()`; afterwards it throws rather than silently having no effect.
 *
 * - `wasmFile`: a URL for `sone.wasm`, or a compiled `WebAssembly.Module`. Needed
 *   only if your bundler does not find the file by itself, or to serve it from
 *   somewhere else. It must come from the installed version of Sone. Node.js uses
 *   the native addon when there is one, so it does not need this.
 * - `engine`: `"native"` or `"wasm"` instead of picking automatically, as does
 *   the `SONE_ENGINE` environment variable.
 */
export function configureSkia(options: {
  wasmFile?: WasmSource;
  engine?: Engine;
}): void {
  if (pending != null) {
    throw new Error(
      "configureSkia() must be called before the first render — the engine is already initialized.",
    );
  }
  if (options.wasmFile != null) wasmFile = options.wasmFile;
  if (options.engine != null) requested = options.engine;
}

async function load(): Promise<NativeEngine> {
  const native = platform.loadNative(requested);
  if (native != null) return native;
  const { loadWasm } = await import("./wasm.ts");
  try {
    return await loadWasm(wasmFile ?? (await platform.readWasm()));
  } catch (cause) {
    throw new Error(
      `Sone could not load its engine. ${(cause as Error).message}\nIf your bundler leaves out sone.wasm, see https://github.com/seanghay/sone/blob/main/docs/browsers.md`,
      { cause },
    );
  }
}

/** Load the engine. Idempotent, and safe to call concurrently. */
export function ready(): Promise<NativeEngine> {
  pending ??= load().then(
    (loaded) => {
      instance = loaded;
      return loaded;
    },
    (error) => {
      // Let a later call try again, for example after a failed download.
      pending = null;
      throw error;
    },
  );
  return pending;
}

/**
 * The loaded engine.
 * @throws if called before `ready()` has resolved.
 */
export function engine(): NativeEngine {
  if (instance == null) {
    throw new Error(
      "Sone's engine is not loaded yet. Await a render or Font.load() first.",
    );
  }
  return instance;
}
