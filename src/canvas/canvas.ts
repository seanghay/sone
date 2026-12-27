/**
 * Output surface.
 *
 * A canvas holds what was drawn at logical size, independent of density. Each
 * export replays it as pixels, PDF or SVG. Text stays glyphs rather than pixels,
 * so PDF and SVG come out as vectors with selectable text.
 */

import { engine } from "../engine/load.ts";
import type { NativePdfOptions, NativePicture } from "../engine/types.ts";
import { hasHeadings, type Tag } from "../render/tags.ts";

export type OutputFormat =
  | "png"
  | "jpg"
  | "jpeg"
  | "webp"
  | "raw"
  | "pdf"
  | "svg";

export interface ExportOptions {
  /**
   * 0..1, for jpg and webp. Below 1, a pdf stores photos without transparency as
   * JPEG, which takes less room.
   */
  quality?: number;
  /**
   * Pixels per unit of images. In a pdf, where a unit is 1/96 of an inch, this is
   * only for what has to become pixels, such as blurs and shadows. An svg has
   * none.
   */
  density?: number;
}

export interface PdfOptions extends ExportOptions {
  /** The name of the document, which viewers show instead of the file name. */
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string | string[];
  /** The language it is written in, such as `"en"` or `"km-KH"`. */
  lang?: string;
  /** Left out unless given, so the same document always gives the same file. */
  created?: Date;
  /** The same for when it was last changed. */
  modified?: Date;
  /**
   * Say what is a heading, paragraph, list, table or image, for screen readers.
   * See `.heading()`, `.alt()` and the `.header()` of table cells.
   */
  tagged?: boolean;
  /** List the headings as bookmarks. Makes the file tagged too. */
  bookmarks?: boolean;
  /** Write PDF/A-2b, for archives. */
  pdfA?: boolean;
}

/** Per format, something that was used and that it has no equivalent for. */
export type Missing = { [format in OutputFormat]?: string };

/** Options that 1.4 passed on to `skia-canvas`, and what to do instead. */
const REMOVED_OPTIONS: Record<string, string> = {
  matte: "Give the document a color with sone(node, { background })",
  outline: "Text in an svg stays text, so it needs the fonts where it is shown",
  page: "Use sone(node, config).pages(), and export one of them",
  msaa: "Edges are always smooth",
  downsample: "Lower the quality instead",
  colorType: "Pixels from .raw() are always RGBA",
};

function checkOptions(options: ExportOptions): void {
  for (const name of Object.keys(options)) {
    if (!Object.hasOwn(REMOVED_OPTIONS, name)) continue;
    throw new TypeError(
      `The option ${name} is gone in Sone 2. ${REMOVED_OPTIONS[name]}.`,
    );
  }
}

const warned = new Set<string>();

export class SoneCanvas {
  readonly width: number;
  readonly height: number;
  /** Pixel density for raster export. */
  density = 1;

  /** The first is at the bottom. */
  private layers: NativePicture[] = [];
  private deleted = false;
  private missing: Missing = {};
  /** What the parts of the document are, for a tagged PDF. */
  tags?: Tag;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  /** Add a drawing on top. The canvas takes ownership of it. */
  add(picture: NativePicture, missing?: Missing): void {
    this.layers.push(picture);
    Object.assign(this.missing, missing);
  }

  /** Say so when an effect is left out. */
  warn(format: OutputFormat): void {
    const effect = this.missing[format];
    if (effect == null) return;
    const message = `[sone] ${format.toUpperCase()} files have no equivalent of ${effect}, so it has no effect there.`;
    if (warned.has(message)) return;
    warned.add(message);
    console.warn(message);
  }

  /** @deprecated Draw with `Path` or an SVG in a `Photo`. */
  getContext(): never {
    throw new Error(
      "Nothing can be drawn on a canvas by hand in Sone 2. Put a Path in the document, or a Photo with an SVG.",
    );
  }

  /** Everything as one picture. */
  picture(): NativePicture {
    if (this.deleted) throw new Error("SoneCanvas has been disposed.");
    if (this.layers.length !== 1) {
      const all = engine().stack(this.layers, this.width, this.height);
      for (const layer of this.layers) layer.dispose();
      this.layers = [all];
    }
    return this.layers[0];
  }

  toBuffer(format: "pdf", options?: PdfOptions): Uint8Array;
  toBuffer(format: OutputFormat, options?: ExportOptions): Uint8Array;
  toBuffer(format: OutputFormat, options: ExportOptions = {}): Uint8Array {
    if (format === "pdf")
      return engine().picturesToPdf(...pdf([this], options));
    return this.picture().export(...this.exportArgs(format, options));
  }

  /** Like `toBuffer`, but off the main thread when the engine has threads. */
  async toBufferAsync(format: "pdf", options?: PdfOptions): Promise<Uint8Array>;
  async toBufferAsync(
    format: OutputFormat,
    options?: ExportOptions,
  ): Promise<Uint8Array>;
  async toBufferAsync(
    format: OutputFormat,
    options: ExportOptions = {},
  ): Promise<Uint8Array> {
    if (format === "pdf") return combineToPdfAsync([this], options);
    return this.picture().exportAsync(...this.exportArgs(format, options));
  }

  private exportArgs(format: OutputFormat, options: ExportOptions) {
    checkOptions(options);
    this.warn(format);
    return [
      this.width,
      this.height,
      format,
      // Skia takes 0..100; sone's public API takes 0..1.
      Math.min(100, Math.max(0, Math.round((options.quality ?? 1) * 100))),
      options.density ?? this.density,
    ] as const;
  }

  /** Release the drawing. */
  delete(): void {
    for (const layer of this.layers) layer.dispose();
    this.layers = [];
    this.deleted = true;
  }
}

function dateParts(name: string, date: Date | undefined) {
  if (date == null) return;
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    throw new TypeError(`The ${name} date of a PDF must be a valid Date.`);
  }
  return [
    date.getUTCFullYear(),
    date.getUTCMonth() + 1,
    date.getUTCDate(),
    date.getUTCHours(),
    date.getUTCMinutes(),
    date.getUTCSeconds(),
    date.getUTCDay(),
  ];
}

/** What the engine needs for a PDF with a page per canvas. */
function pdf(
  canvases: SoneCanvas[],
  options: PdfOptions,
): [NativePicture[], number[], string] {
  checkOptions(options);
  const { quality, density, tagged, bookmarks } = options;
  const { tags } = canvases[0];
  if ((tagged || bookmarks) && tags == null) {
    throw new Error(
      "A canvas has no tags or bookmarks. Use sone(node).pdf() for a PDF with them.",
    );
  }
  if (bookmarks && tags != null && !hasHeadings(tags)) {
    console.warn(
      "[sone] There are no bookmarks, as they come from texts with .heading().",
    );
  }
  for (const canvas of canvases) canvas.warn("pdf");
  const native: NativePdfOptions = {
    title: options.title,
    author: options.author,
    subject: options.subject,
    keywords: [options.keywords ?? []].flat().join(", "),
    lang: options.lang,
    created: dateParts("created", options.created),
    modified: dateParts("modified", options.modified),
    quality:
      quality == null || quality >= 1
        ? undefined
        : Math.max(0, Math.round(quality * 100)),
    density: density ?? canvases[0].density,
    pdfA: options.pdfA,
    bookmarks,
    tags: tagged || bookmarks ? tags : undefined,
  };
  return [
    canvases.map((canvas) => canvas.picture()),
    canvases.flatMap((canvas) => [canvas.width, canvas.height]),
    JSON.stringify(native),
  ];
}

/** Assemble one PDF from several rendered canvases, one page each. */
export async function combineToPdfAsync(
  canvases: SoneCanvas[],
  options: PdfOptions = {},
): Promise<Uint8Array> {
  if (canvases.length === 0) return new Uint8Array(0);
  return engine().picturesToPdfAsync(...pdf(canvases, options));
}
