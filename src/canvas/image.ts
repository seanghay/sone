/**
 * Decoded images.
 */

import { engine } from "../engine/load.ts";
import type { NativeImage } from "../engine/types.ts";

export class SoneImage {
  readonly width: number;
  readonly height: number;
  readonly #image: NativeImage;

  constructor(image: NativeImage) {
    this.#image = image;
    this.width = image.width;
    this.height = image.height;
  }

  /** The engine's image. */
  get image(): NativeImage {
    return this.#image;
  }

  /** Decode PNG / JPEG / WebP / GIF / SVG bytes. */
  static decode(bytes: Uint8Array): SoneImage {
    if (looksLikeSvg(bytes)) {
      // `qrcode()` returns SVG, and it is a documented input to `Photo`.
      const markup = new TextDecoder().decode(bytes);
      return new SoneImage(engine().rasterizeSvg(markup));
    }

    const decoded = engine().decodeImage(bytes);
    if (decoded == null) {
      throw new Error(
        "Failed to decode image. Supported formats are PNG, JPEG, WebP, GIF and SVG.",
      );
    }
    return new SoneImage(decoded);
  }

  /** Release the pixels now instead of on garbage collection. */
  delete(): void {
    this.#image.dispose();
  }
}

/** Cheap sniff for SVG markup, skipping any leading whitespace or BOM. */
function looksLikeSvg(bytes: Uint8Array): boolean {
  const head = new TextDecoder()
    .decode(bytes.subarray(0, 512))
    .replace(/^﻿/, "")
    .trimStart()
    .toLowerCase();
  return head.startsWith("<svg") || head.startsWith("<?xml");
}
