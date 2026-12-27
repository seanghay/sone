/**
 * Rendering: resolve the tree, lay it out and draw it in the engine, and put
 * pages together.
 */

import { type Missing, SoneCanvas } from "../canvas/canvas.ts";
import type { SoneImage } from "../canvas/image.ts";
import { type PageSize, pageSize } from "../css/page.ts";
import {
  type AbsoluteLength,
  lengthOf,
  pixelsPer,
  type Unit,
} from "../css/units.ts";
import { FontRegistry } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";
import {
  type NativeDocument,
  type NativePicture,
  Output,
} from "../engine/types.ts";
import type { ColorValue, SoneNode } from "../nodes/index.ts";
import { type CompiledNode, compile, findFonts } from "./compile.ts";
import { createMetadata } from "./metadata.ts";
import { loadImage } from "./resources.ts";
import { type SerializedDocument, serialize } from "./serialize.ts";
import { tagsOf } from "./tags.ts";

export type { FontData, FontFile, FontSource } from "./resources.ts";

/** Per-page information passed to dynamic header/footer functions. */
export interface SonePageInfo {
  /** 1-based page number */
  pageNumber: number;
  /** Total number of pages in the document */
  totalPages: number;
}

/**
 * A header or footer value: either a static node (same on every page) or a
 * function that receives page info and returns a node (rendered per-page).
 */
export type SoneHeaderFooter = SoneNode | ((info: SonePageInfo) => SoneNode);

/**
 * Configuration for rendering
 */
export interface SoneRenderConfig {
  /**
   * What plain numbers stand for, here and in every node: `"pt"` to lay out in
   * points, `"mm"`, or a number of pixels, such as `96 / 300` for artwork with 300
   * dots per inch. Values that have a unit, such as `"4mm"`, keep it. The default
   * is `"px"`, 1/96 of an inch.
   * @example sone(node, { unit: "pt", page: { width: 595, height: 842 } })
   */
  unit?: Unit;
  /** canvas width (auto-sized if not specified) */
  width?: AbsoluteLength;
  /** canvas height (auto-sized if not specified) */
  height?: AbsoluteLength;
  /** canvas background color */
  background?: ColorValue;
  /** image cache for performance */
  cache?: Map<string | Uint8Array, SoneImage>;
  /**
   * Divide the document into pages of this size, with the margins inside. `png()`
   * and the other images are still the whole document, as wide as a page; for one
   * per page, use `pages()`.
   * @example page: "A4"
   * @example page: "Letter landscape"
   * @example page: { width: "100mm", height: "150mm" }
   */
  page?: PageSize;
  /** The same with only a height, for pages as wide as `width` or the content */
  pageHeight?: AbsoluteLength;
  /**
   * Node (or function returning a node) rendered at the top of every page.
   * When a function, it receives `{ pageNumber, totalPages }` per page.
   */
  header?: SoneHeaderFooter;
  /**
   * Node (or function returning a node) rendered at the bottom of every page.
   * When a function, it receives `{ pageNumber, totalPages }` per page.
   */
  footer?: SoneHeaderFooter;
  /**
   * Page margins, such as `20` or `"15mm"`. A single value applies to all sides; an object
   * sets each side individually. Left/right expand the canvas; top/bottom
   * add space between the header/footer bands and the content area.
   */
  margin?:
    | AbsoluteLength
    | {
        top?: AbsoluteLength;
        right?: AbsoluteLength;
        bottom?: AbsoluteLength;
        left?: AbsoluteLength;
      };
  /**
   * Controls the height of the last page.
   * - `"uniform"` (default) — every page canvas is the same height; the last
   *   page has whitespace below the content.
   * - `"content"` — the last page canvas is only as tall as its content.
   */
  lastPageHeight?: "uniform" | "content";
}

/** Further than any document reaches. */
const FAR = 1e9;

/** A configuration with every length in pixels. */
interface Measured
  extends Pick<
    SoneRenderConfig,
    "background" | "cache" | "header" | "footer" | "lastPageHeight"
  > {
  /** How many pixels a plain number in a node stands for. */
  scale: number;
  width?: number;
  height?: number;
  pageHeight?: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

/** Needs a loaded engine. */
function measured(config: SoneRenderConfig = {}): Measured {
  const { unit, page, width, height, pageHeight, margin, ...others } = config;
  const scale = pixelsPer(unit);
  const length = (value: AbsoluteLength) =>
    typeof value === "number" ? value * scale : lengthOf(value);
  const pixels = (value: AbsoluteLength | undefined) =>
    value == null ? undefined : length(value);

  const sides = typeof margin === "object" && margin != null ? margin : {};
  const all = typeof margin === "object" ? 0 : (margin ?? 0);
  const { top = all, right = all, bottom = all, left = all } = sides;
  const out: Measured = {
    ...others,
    scale,
    width: pixels(width),
    height: pixels(height),
    pageHeight: pixels(pageHeight),
    margin: {
      top: length(top),
      right: length(right),
      bottom: length(bottom),
      left: length(left),
    },
  };
  if (page == null) return out;
  for (const name of ["width", "height", "pageHeight"] as const) {
    if (config[name] == null) continue;
    throw new Error(
      `\`page\` is already the size of a page, so leave out \`${name}\`. For another size, use page: { width, height }.`,
    );
  }
  [out.width, out.pageHeight] = pageSize(page, scale);
  return out;
}

/**
 * How many pixels there are to one of the layout, for the edges of boxes to be
 * sharp. A canvas can become an image of any density, and a PDF has no pixels.
 */
function densityOf(output: Output, density: number): number {
  if (output === Output.Image) return density;
  return output === Output.Any ? 1 : 0;
}

/** The size of a canvas, which is as sharp at its own edges for that. */
function sizeOf(output: Output, width: number, height: number) {
  if (output !== Output.Any) return [width, height];
  return [Math.max(Math.round(width), 1), Math.max(Math.round(height), 1)];
}

interface Layout {
  document: NativeDocument;
  root: CompiledNode;
  source: SerializedDocument;
}

/** Resolve and lay out a node. The caller disposes of the document. */
async function layoutNode(
  fonts: FontRegistry,
  node: SoneNode,
  config: Measured,
): Promise<Layout> {
  // Photos sharing a source share one decoded image, in this render and, with
  // a cache in the config, across renders.
  const pending = new Map<string | Uint8Array, Promise<SoneImage>>();
  const load = (src: string | Uint8Array): Promise<SoneImage> => {
    const cached = config.cache?.get(src);
    if (cached != null) return Promise.resolve(cached);
    let image = pending.get(src);
    if (image == null) {
      image = loadImage(src).then((loaded) => {
        config.cache?.set(src, loaded);
        return loaded;
      });
      pending.set(src, image);
    }
    return image;
  };

  const root = await compile(node, load, config.scale);
  if (root == null) throw new Error("Unable to create canvas!");
  fonts.check(findFonts(root));
  const source = serialize(root);
  const document = await fonts
    .engine()
    .layout(source.json, source.images, config.width, config.height);
  for (const note of document.notes) console.warn(`[sone] ${note}`);
  return { document, root, source };
}

/** Make sure that links to places in the document lead somewhere. */
function checkAnchors(content: Layout, bands: Layout[] = []): void {
  const { anchors } = content.source;
  for (const { source } of bands) {
    for (const name of source.anchors) {
      throw new Error(
        `The anchor ${JSON.stringify(name)} is in a header or footer, which is on every page.`,
      );
    }
  }
  for (const { source } of [content, ...bands]) {
    for (const name of source.targets) {
      if (anchors.has(name)) continue;
      throw new Error(
        `There is a link to "#${name}", but nothing has .anchor(${JSON.stringify(name)}).`,
      );
    }
  }
}

/** The tags of a document, if the output has any. */
function tags({ root, source }: Layout, output: Output) {
  return output === Output.TaggedPdf ? tagsOf(root, source.parts) : undefined;
}

async function drawWhole(
  layout: Layout,
  background: ColorValue | undefined,
  output: Output,
  density = 1,
) {
  const { document, source } = layout;
  checkAnchors(layout);
  const [width, height] = sizeOf(output, document.width, document.height);
  const page = [width, height, 0, 0];
  const picture = await document.draw(
    page,
    background || undefined,
    output,
    densityOf(output, density),
  );
  const canvas = new SoneCanvas(width, height);
  canvas.add(picture, source.missing);
  canvas.tags = tags(layout, output);
  return canvas;
}

/** Renders with fonts of its own. */
export class Renderer {
  readonly fonts = new FontRegistry();

  /** `output` says what the canvas may be exported as, and at what density. */
  async render(
    node: SoneNode,
    config?: SoneRenderConfig,
    output: Output = Output.Any,
    density?: number,
  ): Promise<SoneCanvas> {
    await ready();
    const layout = await layoutNode(this.fonts, node, measured(config));
    try {
      return await drawWhole(layout, config?.background, output, density);
    } finally {
      layout.document.dispose();
    }
  }

  async renderWithMetadata(node: SoneNode, config?: SoneRenderConfig) {
    await ready();
    const layout = await layoutNode(this.fonts, node, measured(config));
    const { document, root, source } = layout;
    try {
      const canvas = await drawWhole(layout, config?.background, Output.Any);
      return { canvas, metadata: await createMetadata(document, root, source) };
    } finally {
      document.dispose();
    }
  }

  async renderPages(
    node: SoneNode,
    options?: SoneRenderConfig,
    output: Output = Output.Any,
  ): Promise<SoneCanvas[]> {
    await ready();
    const config = measured(options);
    const missing: Missing = {};
    const { margin, width: configured } = config;
    const layouts: Layout[] = [];
    const layout = async (target: SoneNode, targetConfig: Measured) => {
      const result = await layoutNode(this.fonts, target, targetConfig);
      layouts.push(result);
      Object.assign(missing, result.source.missing);
      return result.document;
    };

    try {
      // A configured width is the exact canvas width, with the margins inside it.
      // Without one, the canvas is the content plus the margins.
      const content = await layout(
        node,
        configured == null
          ? config
          : { ...config, width: configured - margin.left - margin.right },
      );
      const outer = configured ?? content.width + margin.left + margin.right;
      const pageHeight = config.pageHeight ?? content.height;

      // Headers and footers span the full canvas width. One given as a function
      // is laid out once with placeholder numbers to learn its height, then again
      // for every page.
      const bandConfig = { ...config, width: outer, height: undefined };
      const band = async (value: SoneHeaderFooter | undefined) => {
        if (value == null) return { height: 0, page: async () => undefined };
        const resolve = (info: SonePageInfo) =>
          layout(typeof value === "function" ? value(info) : value, bandConfig);
        const first = await resolve({ pageNumber: 1, totalPages: 1 });
        return {
          height: first.height,
          page: typeof value === "function" ? resolve : async () => first,
        };
      };
      const header = await band(config.header);
      const footer = await band(config.footer);

      const taken = header.height + footer.height + margin.top + margin.bottom;
      const available = pageHeight - taken;
      if (available <= 0) {
        if (config.pageHeight != null) {
          throw new Error(
            `The header, footer and margins take ${Math.round(taken)} pixels, which leaves no room on a page of ${pageHeight}.`,
          );
        }
        if (taken > 0) {
          throw new Error(
            "A header, a footer or margins need pages of a size. Set `page` or `pageHeight`.",
          );
        }
        return [];
      }

      const starts = [0, ...(await content.breaks(available))];
      const end = starts.pop() as number;
      const top = header.height + margin.top;
      const hasBands = top > 0 || footer.height > 0 || margin.bottom > 0;

      const bands: (NativeDocument | undefined)[][] = [];
      for (let i = 0; i < starts.length; i++) {
        const info = { pageNumber: i + 1, totalPages: starts.length };
        bands.push([await header.page(info), await footer.page(info)]);
      }
      const [body, ...others] = layouts;
      checkAnchors(body, others);
      const isTagged = output === Output.TaggedPdf;
      const density = densityOf(output, 1);
      const contentTags = tags(body, output);

      const drawPage = async (start: number, i: number) => {
        const used = Math.min((starts[i + 1] ?? end) - start, available);
        const isLast = i === starts.length - 1;
        const bodyHeight =
          isLast && config.lastPageHeight === "content" ? used : available;
        const footerTop = top + bodyHeight + margin.bottom;
        const [width, height] = sizeOf(
          output,
          outer,
          footerTop + footer.height,
        );

        const [above, below] = bands[i];
        const layers: Promise<NativePicture>[] = [
          content.draw(
            [
              ...[width, height, margin.left, top - start],
              ...(hasBands ? [top, bodyHeight] : [0, height]),
              // Whatever sticks out at either end is on no other page.
              i === 0 ? -FAR : top,
              isLast ? FAR : top + used,
            ],
            config.background || undefined,
            output,
            density,
          ),
        ];
        if (above != null) {
          const area = [0, 0, 0, header.height];
          const use = isTagged ? Output.Header : output;
          const page = [width, height, ...area];
          layers.push(above.draw(page, undefined, use, density));
        }
        if (below != null) {
          const area = [0, footerTop, footerTop, footer.height];
          const use = isTagged ? Output.Footer : output;
          const page = [width, height, ...area];
          layers.push(below.draw(page, undefined, use, density));
        }
        const canvas = new SoneCanvas(width, height);
        for (const layer of await Promise.all(layers)) {
          canvas.add(layer, missing);
        }
        canvas.tags = contentTags;
        return canvas;
      };
      return await Promise.all(starts.map(drawPage));
    } finally {
      for (const { document } of layouts) document.dispose();
    }
  }
}

/** The one behind `sone()` and `Font`. */
export const shared = new Renderer();
