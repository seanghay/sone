/**
 * The main entry points: `sone()`, `Font` and `createSone()`.
 */
import { wrap } from "./bytes.ts";
import {
  combineToPdfAsync,
  type ExportOptions,
  type OutputFormat,
  type PdfOptions,
} from "./canvas/canvas.ts";
import type { FontRegistry } from "./engine/fonts.ts";
import { Output } from "./engine/types.ts";
import type { SoneNode } from "./nodes/index.ts";
import { Renderer, type SoneRenderConfig, shared } from "./render/render.ts";
import { type FontSource, loadFonts } from "./render/resources.ts";

function outputs(
  renderer: Renderer,
  node: SoneNode,
  config?: SoneRenderConfig,
) {
  const encode = async (format: OutputFormat, options?: ExportOptions) => {
    const output = format === "svg" ? Output.Any : Output.Image;
    const { density } = options ?? {};
    const canvas = await renderer.render(node, config, output, density);
    try {
      return wrap(await canvas.toBufferAsync(format, options));
    } finally {
      canvas.delete();
    }
  };

  return {
    /**
     * JPEG image.
     * @example jpg({ quality: 0.9 })
     */
    jpg: async (options?: ExportOptions) => {
      if (typeof options === "number") {
        throw new TypeError(
          `.jpg() takes an object in Sone 2. Use .jpg({ quality: ${options} }).`,
        );
      }
      return encode("jpg", options);
    },
    /** PNG image. */
    png: (options?: ExportOptions) => encode("png", options),
    /** SVG vector graphic with live `<text>` elements. */
    svg: (options?: ExportOptions) => encode("svg", options),
    /**
     * PDF document. With `page` or `pageHeight` in the config, it has as many
     * pages as the content needs. Text stays selectable.
     * @example pdf({ title: "Report", lang: "en", bookmarks: true })
     */
    pdf: async (options: PdfOptions = {}) => {
      const tagged = options.tagged || options.bookmarks;
      const output = tagged ? Output.TaggedPdf : Output.Pdf;
      const pages =
        (config?.page ?? config?.pageHeight)
          ? await renderer.renderPages(node, config, output)
          : [await renderer.render(node, config, output)];
      try {
        return wrap(await combineToPdfAsync(pages, options));
      } finally {
        for (const page of pages) page.delete();
      }
    },
    /** WebP image. */
    webp: (options?: ExportOptions) => encode("webp", options),
    /** Raw RGBA pixel buffer. */
    raw: (options?: ExportOptions) => encode("raw", options),
    /** The rendered canvas, for custom export. */
    canvas: () => renderer.render(node, config),
    /** The canvas, and where every node, line and word is on it. */
    canvasWithMetadata: () => renderer.renderWithMetadata(node, config),
    /** One canvas per page, for `page` or `pageHeight` in the config. */
    pages: () => renderer.renderPages(node, config),
  };
}

/** Loads and removes the fonts of one renderer. */
export interface SoneFonts {
  /**
   * Load a font family from paths, URLs or bytes. The weight and style of each
   * file are read from it; give them where the file is wrong. With a
   * `unicodeRange`, a file is only used for those characters.
   * @example load("Inter", ["Inter-Regular.ttf", "Inter-Bold.ttf"])
   * @example load("Old", ["Old.ttf", { src: "OldBold.ttf", weight: 700 }])
   * @example load("Khmer", ["Battambang.ttf", { src: "Moul.ttf", unicodeRange: "U+17E0-17E9" }])
   */
  load(name: string, source: FontSource): Promise<void>;
  /** Unregister a previously loaded font. */
  unload(name: string): Promise<void>;
  /** Remove every registered font. */
  reset(): void;
  /** Whether a font with this name is registered. */
  has(name: string): boolean;
}

const manage = (fonts: FontRegistry): SoneFonts => ({
  load: (name, source) => loadFonts(fonts, { [name]: source }),
  unload: async (name) => fonts.unregister(name),
  reset: () => fonts.reset(),
  has: (name) => fonts.has(name),
});

/** One method per output format. */
export type SoneOutputs = ReturnType<typeof outputs>;

/**
 * Render a node, exposing one method per output format.
 *
 * On Node the byte-returning methods yield a `Buffer` at runtime (typed as
 * `Uint8Array`); other runtimes return a plain `Uint8Array`.
 */
export function sone(node: SoneNode, config?: SoneRenderConfig): SoneOutputs {
  return outputs(shared, node, config);
}

/**
 * Font management. System fonts are never used, so at least one font must be
 * registered before rendering any text.
 */
export const Font: SoneFonts = manage(shared.fonts);

/** `sone()` with fonts of its own. */
export interface Sone {
  (node: SoneNode, config?: SoneRenderConfig): SoneOutputs;
  /** The fonts only this renderer uses. */
  readonly fonts: SoneFonts;
  /**
   * Release the fonts and the thread. Renders in progress still finish. Without
   * this, both go once the renderer is garbage collected.
   */
  dispose(): void;
}

/**
 * Create a renderer with fonts of its own, separate from `Font` and from other
 * renderers. The first font is the default.
 *
 * On Node.js each renderer lays out and draws on its own thread, and two can work
 * at the same time. Create one and keep it, rather than one per render.
 *
 * @example
 * const sone = await createSone({ fonts: { Inter: "fonts/Inter.ttf" } });
 * const pdf = await sone(Text("Hello")).pdf();
 */
export async function createSone(
  options: { fonts?: Record<string, FontSource> } = {},
): Promise<Sone> {
  const renderer = new Renderer();
  try {
    await loadFonts(renderer.fonts, options.fonts ?? {});
  } catch (error) {
    renderer.fonts.dispose();
    throw error;
  }
  return Object.assign(
    (node: SoneNode, config?: SoneRenderConfig) =>
      outputs(renderer, node, config),
    {
      fonts: manage(renderer.fonts),
      dispose: () => renderer.fonts.dispose(),
    },
  );
}
