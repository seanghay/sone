/**
 * The main entry points: `sone()` and `Font`.
 */
import {
  combineToPdfAsync,
  type ExportOptions,
  type OutputFormat,
  type SoneCanvas,
} from "./canvas/canvas.ts";
import type { SoneNode } from "./nodes/index.ts";
import {
  render,
  renderPages,
  renderWithMetadata,
  type SoneRenderConfig,
} from "./render/render.ts";
import {
  type FontSource,
  fonts,
  registerFont,
  wrap,
} from "./render/resources.ts";

/**
 * Render a node, exposing one method per output format.
 *
 * On Node the byte-returning methods yield a `Buffer` at runtime (typed as
 * `Uint8Array`); other runtimes return a plain `Uint8Array`.
 */
export function sone(node: SoneNode, config?: SoneRenderConfig) {
  const build = () => render<SoneCanvas>(node, config);

  const encode = async (format: OutputFormat, options?: ExportOptions) => {
    const canvas = await build();
    try {
      return wrap(await canvas.toBufferAsync(format, options));
    } finally {
      canvas.delete();
    }
  };

  return {
    /** JPEG image. `quality` is 0..1 (default 1). */
    jpg: (quality = 1.0, options?: ExportOptions) =>
      encode("jpg", { quality, ...options }),
    /** PNG image. */
    png: (options?: ExportOptions) => encode("png", options),
    /** SVG vector graphic with live `<text>` elements. */
    svg: (options?: ExportOptions) => encode("svg", options),
    /**
     * PDF document. With `pageHeight` set in config, produces one page per
     * canvas from `pages()`; text stays selectable with subsetted fonts.
     */
    pdf: async (options?: ExportOptions) => {
      if (config?.pageHeight) {
        const pages = await renderPages(node, config);
        if (pages.length === 0) return wrap(new Uint8Array(0));
        try {
          return wrap(await combineToPdfAsync(pages));
        } finally {
          for (const page of pages) page.delete();
        }
      }
      return encode("pdf", options);
    },
    /** WebP image. */
    webp: (options?: ExportOptions) => encode("webp", options),
    /** Raw RGBA pixel buffer. */
    raw: (options?: ExportOptions) => encode("raw", options),
    /** The rendered canvas, for custom export. */
    canvas: () => build(),
    canvasWithMetadata: () => renderWithMetadata<SoneCanvas>(node, config),
    /** One canvas per page, using `pageHeight` from config. */
    pages: () => renderPages(node, config),
  };
}

/**
 * Font management. System fonts are never used, so at least one font must be
 * registered before rendering any text.
 */
export const Font = {
  /** Load and register a font from a path, URL, or raw bytes. */
  load: (name: string, source: FontSource) => registerFont(name, source),
  /** Unregister a previously loaded font. */
  unload: async (name: string) => fonts.unregister(name),
  /** Remove every registered font. */
  reset: () => fonts.reset(),
  /** Whether a font with this name is registered. */
  has: (name: string) => fonts.has(name),
};
