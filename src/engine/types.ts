/**
 * What `render.ts` and the output classes need from the Rust engine. The
 * native addon implements it directly; `wasm.ts` adapts the WebAssembly build.
 */

export interface NativeImage {
  readonly width: number;
  readonly height: number;
  dispose(): void;
}

type ExportArgs = [
  width: number,
  height: number,
  format: string,
  quality: number,
  density: number,
];

export interface NativePicture {
  dispose(): void;
  export(...args: ExportArgs): Uint8Array;
  exportAsync(...args: ExportArgs): Promise<Uint8Array>;
}

/** A laid out document. Work on it runs in the order it is asked for. */
export interface NativeDocument {
  readonly width: number;
  readonly height: number;
  /**
   * `page` holds the width, height and offset (x, y) of the canvas, then
   * optionally the top and height of a band to clip to. `svg` says whether the
   * picture may be exported as one, which can take a second recording.
   */
  draw(
    page: number[],
    background?: string,
    svg?: boolean,
  ): Promise<NativePicture>;
  /** Offsets at which each page after the first begins. */
  breaks(pageHeight: number): Promise<number[]>;
  /** Geometry of every node, as JSON. */
  metadata(): Promise<string>;
  dispose(): void;
}

/**
 * A set of fonts. The addon gives each its own thread, which does the layout and
 * drawing. WebAssembly has no threads, so there the work is done at once.
 */
export interface NativeFonts {
  register(family: string, bytes: Uint8Array): Promise<boolean>;
  unregister(family: string): void;
  reset(): void;
  layout(
    json: string,
    images: NativeImage[],
    width?: number,
    height?: number,
  ): Promise<NativeDocument>;
  /** Let go of the fonts. Documents still in use keep working. */
  dispose(): void;
}

export interface NativeHighlighter {
  /**
   * Lines of `[text, color, font style bits]`, as JSON, for the theme at index
   * `theme`.
   */
  tokens(code: string, language: string, theme: number): string;
}

export interface NativeEngine {
  /** Finish what is being laid out or drawn, and nothing more. Addon only. */
  shutdown?(): void;
  NativeFonts: new () => NativeFonts;
  /**
   * Absent in WebAssembly. `source` is JSON: `{ languages, themes }` as in the
   * `shiki` package.
   */
  NativeHighlighter?: new (
    source: string,
  ) => NativeHighlighter;
  /** CSS gradients as a JSON tree. */
  parseGradients(source: string): string;
  /** Pixels, and the fraction that is a percentage, of a CSS length. */
  parseLength(source: string): number[];
  /** Left, top, right and bottom. */
  pathBounds(source: string): number[];
  parseSvgPath(source: string): Float32Array | null;
  decodeImage(bytes: Uint8Array): NativeImage | null;
  /** Draws an SVG at its own size, up to 8192 pixels a side. */
  rasterizeSvg(markup: string): NativeImage;
  record(
    commands: Float32Array,
    bounds: Float32Array,
    images: NativeImage[],
    pictures: NativePicture[],
  ): NativePicture;
  picturesToPdf(pictures: NativePicture[], sizes: number[]): Uint8Array;
  picturesToPdfAsync(
    pictures: NativePicture[],
    sizes: number[],
  ): Promise<Uint8Array>;
}
