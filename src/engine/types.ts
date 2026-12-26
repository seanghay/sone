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

/** A laid out document. */
export interface NativeDocument {
  readonly width: number;
  readonly height: number;
  /** Offsets at which each page after the first begins. */
  breaks(pageHeight: number): number[];
  /** Geometry of every node, as JSON. */
  metadata(): string;
  dispose(): void;
}

export interface NativeFonts {
  register(family: string, bytes: Uint8Array): boolean;
  unregister(family: string): void;
  reset(): void;
  has(family: string): boolean;
  layout(
    json: string,
    images: NativeImage[],
    width?: number,
    height?: number,
  ): NativeDocument;
  /**
   * `page` holds the width, height and offset (x, y) of the canvas, then
   * optionally the top and height of a band to clip to.
   */
  draw(
    document: NativeDocument,
    page: number[],
    background?: string,
  ): NativePicture;
}

export interface NativeHighlighter {
  /**
   * Lines of `[text, color, font style bits]`, as JSON, for the theme at index
   * `theme`.
   */
  tokens(code: string, language: string, theme: number): string;
}

export interface NativeEngine {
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
