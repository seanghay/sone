/**
 * Output surface.
 *
 * A canvas holds recorded drawing at logical size, independent of density. Each
 * export replays it as pixels, PDF or SVG. Text stays glyphs rather than pixels,
 * so PDF and SVG come out as vectors with selectable text.
 */

import { engine, kit } from "../engine/load.ts";
import type { NativePdfOptions, NativePicture } from "../engine/types.ts";
import { hasHeadings, type Tag } from "../render/tags.ts";
import type { Picture, SkiaCanvas } from "./kit.ts";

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
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string | string[];
  /** The language it is written in, such as `"en"` or `"km-KH"`. */
  lang?: string;
  /** Left out unless given, so the same document always gives the same file. */
  created?: Date;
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

const warned = new Set<string>();

export class SoneCanvas {
  readonly width: number;
  readonly height: number;
  /** Pixel density for raster export. */
  density = 1;

  /** Drawn in order, below anything drawn by hand. */
  private layers: NativePicture[] = [];
  private recording: {
    canvas: SkiaCanvas;
    finish(): Picture;
  } | null = null;
  private deleted = false;
  private missing: Missing = {};
  /** What the parts of the document are, for a tagged PDF. */
  tags?: Tag;

  constructor(width: number, height: number) {
    engine();
    this.width = width;
    this.height = height;
  }

  /** Add a recorded drawing on top. The canvas takes ownership of it. */
  add(picture: NativePicture, missing?: Missing): void {
    this.flatten();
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

  /**
   * A canvas to draw on, over what is already there. `getSkia()` has the paints
   * and paths to use with it.
   */
  getCanvas(): SkiaCanvas {
    if (this.deleted) throw new Error("SoneCanvas has been disposed.");
    if (this.recording == null) {
      const skia = kit();
      const recorder = new skia.PictureRecorder();
      this.recording = {
        canvas: recorder.beginRecording(
          skia.LTRBRect(0, 0, this.width, this.height),
        ),
        finish: () => recorder.finishRecordingAsPicture(),
      };
    }
    return this.recording.canvas;
  }

  /** Turn drawing done by hand into a layer. */
  private flatten(): void {
    if (this.deleted) throw new Error("SoneCanvas has been disposed.");
    const recording = this.recording;
    if (recording == null) return;
    this.recording = null;
    this.layers.push(recording.finish().native);
  }

  /** Everything drawn so far as one picture. */
  picture(): NativePicture {
    this.flatten();
    if (this.layers.length !== 1) {
      const layers = this.layers;
      const canvas = this.getCanvas();
      for (const layer of layers) canvas.drawPicture({ native: layer });
      this.layers = [];
      this.flatten();
      for (const layer of layers) layer.dispose();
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

  /** Release the recorded drawing. */
  delete(): void {
    for (const layer of this.layers) layer.dispose();
    this.layers = [];
    this.recording = null;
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
