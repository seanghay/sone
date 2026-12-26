/**
 * Engine lifecycle.
 *
 * The engine loads asynchronously, but much of Sone's surface is synchronous
 * (`new SoneCanvas()`, `new SonePath()`). `ready()` bridges that: rendering and
 * font loading await it once, and every synchronous call happens after that, so
 * `engine()` is always safe by then.
 */

import { createKit, type SkiaKit } from "../canvas/kit.ts";
import type { NativeEngine } from "./types.ts";
import type { WasmSource } from "./wasm.ts";

/** `native` is a Node.js addon; `wasm` runs everywhere. */
export type Engine = "native" | "wasm";

let instance: NativeEngine | null = null;
let namespace: SkiaKit | null = null;
let pending: Promise<NativeEngine> | null = null;
let wasmFile: WasmSource | undefined;
let requested: Engine | undefined;

/**
 * Choose how the engine loads. Must be called before the first render or
 * `Font.load()`; afterwards it throws rather than silently having no effect.
 *
 * - `wasmFile`: a URL for `sone.wasm`, or a compiled `WebAssembly.Module`. Needed
 *   where the file is not served next to the code, such as edge runtimes. It
 *   must come from the installed version of Sone. Node.js uses the native addon
 *   when there is one, so it does not need this.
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
  const isNode = typeof process !== "undefined" && !!process.versions?.node;
  const choice = requested ?? (isNode ? process.env.SONE_ENGINE : "wasm");
  if (choice !== "wasm") {
    const { loadNative, NativeEngineError } = await import("./native.ts");
    try {
      return await loadNative();
    } catch (error) {
      if (choice === "native" || process.env.SONE_NATIVE_PATH) throw error;
      // Slower but equivalent, so not worth failing for. Where no addon is
      // published there is nothing to report.
      if (error instanceof NativeEngineError && error.installed) {
        process.emitWarning(`${error.message}\nUsing WebAssembly instead.`);
      }
    }
  }
  const { loadWasm } = await import("./wasm.ts");
  return loadWasm(wasmFile);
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
      "Sone's engine is not loaded yet. Await a render, Font.load() or getSkia() first.",
    );
  }
  return instance;
}

/** The namespace for drawing by hand; needs a loaded engine. */
export function kit(): SkiaKit {
  namespace ??= createKit(engine());
  return namespace;
}

/**
 * Load the engine and get what is needed to draw on `SoneCanvas.getCanvas()`:
 * paints, paths, gradients and filters, named as in CanvasKit.
 *
 * @example
 * const skia = await getSkia();
 * const canvas = await sone(node).canvas();
 * const paint = new skia.Paint();
 * paint.setColor(skia.Color(255, 0, 0));
 * canvas.getCanvas().drawRect(skia.LTRBRect(0, 0, 10, 10), paint);
 */
export async function getSkia(): Promise<SkiaKit> {
  await ready();
  return kit();
}
