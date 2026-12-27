/**
 * What `render.ts` and the output classes need from the Rust engine. The
 * native addon implements it directly; `wasm.ts` adapts the WebAssembly build.
 */

import type { Tag } from "../render/tags.ts";

export interface NativeImage {
  readonly width: number;
  readonly height: number;
  dispose(): void;
}

/** What a picture is for. Keep in step with `Output` in `paint/pdf.rs`. */
export const Output = {
  /** PNG, JPEG, WebP or raw pixels. */
  Image: 0,
  /** Whatever a canvas can be exported as. */
  Any: 1,
  Pdf: 2,
  TaggedPdf: 3,
  /** The bands of a tagged PDF, which are not read out on every page. */
  Header: 4,
  Footer: 5,
} as const;
export type Output = (typeof Output)[keyof typeof Output];

/** What `picturesToPdf` takes as JSON. */
export interface NativePdfOptions {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  lang?: string;
  /** Year, month, day, hour, minute, second and day of the week, in UTC. */
  created?: number[];
  modified?: number[];
  /** 0 to 100 stores images without transparency as JPEG. */
  quality?: number;
  density?: number;
  pdfA?: boolean;
  bookmarks?: boolean;
  tags?: Tag;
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
  /** What the user should know about the fonts. The engine says it once. */
  readonly notes: string[];
  /**
   * `page` holds the width, height and offset (x, y) of the canvas, then
   * optionally the top and height of a band to clip to, and where the part starts
   * and ends that is on no other page. `density` is how many pixels there are to
   * one of the layout, for boxes to have sharp edges, or 0 if there are none.
   */
  draw(
    page: number[],
    background?: string,
    output?: Output,
    density?: number,
  ): Promise<NativePicture>;
  /**
   * Divide it into pages: where each one after the first begins, and where the
   * last one ends.
   */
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
  /**
   * `weight` and `style` are for files that are wrong about theirs, and `range`
   * for those that are for some characters only, such as `U+17E0-17E9`.
   */
  register(
    family: string,
    bytes: Uint8Array,
    weight?: number,
    style?: string,
    range?: string,
  ): Promise<void>;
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
  decodeImage(bytes: Uint8Array): NativeImage | null;
  /**
   * Up to 8192 pixels a side. SVGs that would take too much work are refused.
   */
  decodeSvg(markup: string): NativeImage;
  /** One picture with all of these, the first at the bottom. */
  stack(
    pictures: NativePicture[],
    width: number,
    height: number,
  ): NativePicture;
  /** One page per picture. `options` is `NativePdfOptions` as JSON. */
  picturesToPdf(
    pictures: NativePicture[],
    sizes: number[],
    options?: string,
  ): Uint8Array;
  picturesToPdfAsync(
    pictures: NativePicture[],
    sizes: number[],
    options?: string,
  ): Promise<Uint8Array>;
}
