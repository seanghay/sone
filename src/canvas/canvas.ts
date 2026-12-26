/**
 * Output surface.
 *
 * A canvas holds recorded drawing at logical size, independent of density. Each
 * export replays it as pixels, PDF or SVG. Text stays glyphs rather than pixels,
 * so PDF and SVG come out as vectors with selectable text.
 */

import { engine, kit } from "../engine/load.ts";
import type { NativePicture } from "../engine/types.ts";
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
  /** 0..1, honoured by jpg and webp. */
  quality?: number;
  /** Pixel density multiplier for raster output. Ignored by pdf/svg. */
  density?: number;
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

  toBuffer(format: OutputFormat, options: ExportOptions = {}): Uint8Array {
    return this.picture().export(...this.exportArgs(format, options));
  }

  /** Like `toBuffer`, but off the main thread when the engine has threads. */
  async toBufferAsync(
    format: OutputFormat,
    options: ExportOptions = {},
  ): Promise<Uint8Array> {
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

function pdfPages(canvases: SoneCanvas[]): [NativePicture[], number[]] {
  return [
    canvases.map((canvas) => canvas.picture()),
    canvases.flatMap((canvas) => [canvas.width, canvas.height]),
  ];
}

/** Assemble one PDF from several rendered canvases, one page each. */
export async function combineToPdfAsync(
  canvases: SoneCanvas[],
): Promise<Uint8Array> {
  if (canvases.length === 0) return new Uint8Array(0);
  for (const canvas of canvases) canvas.warn("pdf");
  return engine().picturesToPdfAsync(...pdfPages(canvases));
}
