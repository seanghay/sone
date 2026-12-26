/**
 * Adapter over the WebAssembly build (`crates/sone/src/bindings/wasm.rs`), which exposes a
 * plain C interface: objects are integer handles, and bytes, strings and arrays
 * travel through its memory.
 */
import {
  type NativeDocument,
  type NativeEngine,
  type NativeFonts,
  type NativeImage,
  type NativePicture,
  Output,
} from "./types.ts";

/** What Emscripten's generated module provides. */
export interface WasmModule {
  HEAPU8: Uint8Array;
  [name: `_sone_${string}`]: (...args: number[]) => number;
}

/** A WebAssembly binary: where to fetch it, or an already compiled module. */
export type WasmSource = string | WebAssembly.Module;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

type Input = string | Uint8Array | Float32Array | Uint32Array;

async function readBundledBinary(): Promise<Uint8Array> {
  const [{ createRequire }, { readFile }] = await Promise.all([
    import(/* @vite-ignore */ "node:module"),
    import(/* @vite-ignore */ "node:fs/promises"),
  ]);
  return readFile(createRequire(import.meta.url).resolve("#sone.wasm"));
}

export async function loadWasm(source?: WasmSource): Promise<NativeEngine> {
  const { default: create } = await import("#wasm");
  const options: Record<string, unknown> = {};
  // Emscripten would wait forever for a module that fails to start.
  let failed: Promise<never> | undefined;
  if (source instanceof WebAssembly.Module) {
    failed = new Promise((_, reject) => {
      options.instantiateWasm = (
        imports: WebAssembly.Imports,
        done: (instance: WebAssembly.Instance) => void,
      ) => {
        WebAssembly.instantiate(source, imports).then(done).catch(reject);
        return {};
      };
    });
  } else if (source != null) {
    options.locateFile = () => source;
  } else if (typeof process !== "undefined" && process.versions?.node) {
    options.wasmBinary = await readBundledBinary();
  }
  const created = create(options) as Promise<WasmModule>;
  const module = await (failed ? Promise.race([created, failed]) : created);
  if (module._sone_layout == null) {
    throw new Error(
      "The configured WebAssembly file is not Sone's engine. It must be the " +
        "sone.wasm of the installed version; CanvasKit's no longer works.",
    );
  }
  return adapt(module);
}

const Kind = { Document: 0, Image: 1, Picture: 2, Fonts: 3 } as const;

function adapt(m: WasmModule): NativeEngine {
  const bytesOf = (input: Input): Uint8Array =>
    typeof input === "string"
      ? encoder.encode(input)
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);

  /** Copy the inputs into WASM memory for the duration of `run`. */
  function withInputs<T>(
    inputs: Input[],
    run: (...pointers: [pointer: number, count: number][]) => T,
  ): T {
    const blocks: [number, number][] = [];
    try {
      const views = inputs.map((input): [number, number] => {
        const bytes = bytesOf(input);
        const pointer = m._sone_alloc(bytes.length) >>> 0;
        blocks.push([pointer, bytes.length]);
        // Read HEAPU8 each time: it is replaced whenever memory grows.
        m.HEAPU8.set(bytes, pointer);
        const count =
          typeof input === "string" || input instanceof Uint8Array
            ? bytes.length
            : input.length;
        return [pointer, count];
      });
      return run(...views);
    } finally {
      for (const [pointer, size] of blocks) m._sone_dealloc(pointer, size);
    }
  }

  /** Take what the last call left in the result buffer. */
  function result(): Uint8Array {
    const pointer = m._sone_result() >>> 0;
    const bytes = m.HEAPU8.slice(pointer, pointer + m._sone_result_length());
    m._sone_result_clear();
    return bytes;
  }

  const fail = (): never => {
    throw new Error(decoder.decode(result()));
  };
  const handle = (value: number) => (value === 0 ? fail() : value);
  const bytes = (length: number) => (length < 0 ? fail() : result());
  const floats = (length: number) => new Float32Array(bytes(length).buffer);

  const abandoned = new FinalizationRegistry<[number, number]>(
    ([kind, value]) => m._sone_free(kind, value),
  );

  /** Owns one handle, freed by `dispose()` or on garbage collection. */
  class Handle {
    private readonly kind: number;
    handle: number;
    constructor(kind: number, value: number) {
      this.kind = kind;
      this.handle = value;
      abandoned.register(this, [kind, value], this);
    }
    dispose(): void {
      if (this.handle === 0) return;
      abandoned.unregister(this);
      m._sone_free(this.kind, this.handle);
      this.handle = 0;
    }
  }

  const handles = (items: object[]) =>
    Uint32Array.from(items, (item) => (item as Handle).handle);

  class WasmImage extends Handle implements NativeImage {
    readonly width: number;
    readonly height: number;
    constructor(value: number) {
      super(Kind.Image, value);
      this.width = m._sone_image_width(value);
      this.height = m._sone_image_height(value);
    }
  }

  class WasmPicture extends Handle implements NativePicture {
    constructor(value: number) {
      super(Kind.Picture, value);
    }
    export(
      width: number,
      height: number,
      format: string,
      quality: number,
      density: number,
    ): Uint8Array {
      return withInputs([format], ([pointer, count]) =>
        bytes(
          m._sone_export(
            this.handle,
            width,
            height,
            pointer,
            count,
            quality,
            density,
          ),
        ),
      );
    }
    /** There are no threads here, so this only matches the native interface. */
    async exportAsync(...args: Parameters<NativePicture["export"]>) {
      return this.export(...args);
    }
  }

  class WasmDocument extends Handle implements NativeDocument {
    readonly width: number;
    readonly height: number;
    readonly notes: string[];
    constructor(value: number) {
      super(Kind.Document, value);
      this.width = m._sone_layout_width(value);
      this.height = m._sone_layout_height(value);
      this.notes = JSON.parse(
        decoder.decode(bytes(m._sone_layout_notes(value))),
      );
    }
    async draw(
      page: number[],
      background = "",
      output: Output = Output.Image,
    ): Promise<NativePicture> {
      return withInputs(
        [new Float32Array(page), background],
        (area, color) =>
          new WasmPicture(
            handle(m._sone_draw(this.handle, ...area, ...color, output)),
          ),
      );
    }
    async breaks(pageHeight: number) {
      return Array.from(floats(m._sone_breaks(this.handle, pageHeight)));
    }
    async metadata() {
      return decoder.decode(bytes(m._sone_metadata(this.handle)));
    }
  }

  class WasmFonts extends Handle implements NativeFonts {
    constructor() {
      super(Kind.Fonts, m._sone_fonts());
    }
    async register(family: string, data: Uint8Array, weight = 0, style = "") {
      withInputs([family, data, style], (name, font, slant) =>
        bytes(
          m._sone_font_register(
            this.handle,
            ...name,
            ...font,
            ...slant,
            weight,
          ),
        ),
      );
    }
    unregister(family: string): void {
      withInputs([family], (name) =>
        m._sone_font_unregister(this.handle, ...name),
      );
    }
    reset(): void {
      m._sone_font_reset(this.handle);
    }
    async layout(
      json: string,
      images: NativeImage[],
      width = Number.NaN,
      height = Number.NaN,
    ): Promise<NativeDocument> {
      return withInputs(
        [json, handles(images)],
        (text, list) =>
          new WasmDocument(
            handle(
              m._sone_layout(this.handle, ...text, ...list, width, height),
            ),
          ),
      );
    }
  }

  const picturesToPdf = (
    pictures: NativePicture[],
    sizes: number[],
    options = "",
  ) =>
    withInputs(
      [handles(pictures), new Float32Array(sizes), options],
      ([list, count], [size], text) =>
        bytes(m._sone_pdf(list, size, count, ...text)),
    );

  /** Null instead of an error for input that is merely unrecognised. */
  const optional = (length: number) => {
    if (length >= 0) return new Float32Array(result().buffer);
    m._sone_result_clear();
    return null;
  };

  return {
    NativeFonts: WasmFonts,
    parseGradients: (source) =>
      withInputs([source], (text) =>
        decoder.decode(bytes(m._sone_gradients(...text))),
      ),
    pathBounds: (source) =>
      withInputs([source], (text) =>
        Array.from(floats(m._sone_path_bounds(...text))),
      ),
    parseLength: (source) =>
      withInputs([source], (text) =>
        Array.from(floats(m._sone_length(...text))),
      ),
    parseSvgPath: (source) =>
      withInputs([source], (text) => optional(m._sone_svg_path(...text))),
    decodeImage: (data) =>
      withInputs([data], (input) => {
        const value = m._sone_image(...input);
        return value === 0 ? null : new WasmImage(value);
      }),
    decodeSvg: (markup) =>
      withInputs(
        [markup],
        (text) => new WasmImage(handle(m._sone_svg_image(...text))),
      ),
    record: (commands, bounds, images, pictures) =>
      withInputs(
        [commands, bounds, handles([...images, ...pictures])],
        (stream, [area], [list]) =>
          new WasmPicture(
            handle(
              m._sone_record(
                ...stream,
                area,
                list,
                images.length,
                pictures.length,
              ),
            ),
          ),
      ),
    picturesToPdf,
    picturesToPdfAsync: async (pictures, sizes, options) =>
      picturesToPdf(pictures, sizes, options),
  };
}
