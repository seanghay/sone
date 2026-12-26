/**
 * Rendering: resolve the tree, lay it out and draw it in the engine, and put
 * pages together.
 */

import { SoneCanvas } from "../canvas/canvas.ts";
import type { SoneImage } from "../canvas/image.ts";
import { FontRegistry, GENERIC_FAMILIES } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";
import type { NativeDocument, NativePicture } from "../engine/types.ts";
import type { ColorValue, SoneNode, SpanProps } from "../nodes/index.ts";
import { type CompiledNode, compile, findFonts } from "./compile.ts";
import type {
  SoneMetadata,
  SoneMetadataPosition,
  SoneParagraphBlock,
} from "./metadata.ts";
import { loadImage } from "./resources.ts";
import { serialize } from "./serialize.ts";

export type { FontSource } from "./resources.ts";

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
  /** canvas width (auto-sized if not specified) */
  width?: number;
  /** canvas height (auto-sized if not specified) */
  height?: number;
  /** canvas background color */
  background?: ColorValue;
  /** image cache for performance */
  cache?: Map<string | Uint8Array, SoneImage>;
  /** When set, enables pagination — each page is this many pixels tall */
  pageHeight?: number;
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
   * Page margins (pixels). A single number applies to all sides; an object
   * sets each side individually. Left/right expand the canvas; top/bottom
   * add space between the header/footer bands and the content area.
   */
  margin?:
    | number
    | { top?: number; right?: number; bottom?: number; left?: number };
  /**
   * Controls the height of the last page.
   * - `"uniform"` (default) — every page canvas is the same height; the last
   *   page has whitespace below the content.
   * - `"content"` — the last page canvas is only as tall as its content.
   */
  lastPageHeight?: "uniform" | "content";
}

interface Layout {
  document: NativeDocument;
  root: CompiledNode;
  styles: SpanProps[];
}

/** Resolve and lay out a node. The caller disposes of the document. */
async function layoutNode(
  fonts: FontRegistry,
  node: SoneNode,
  config: SoneRenderConfig | undefined,
): Promise<Layout> {
  await ready();
  for (const font of findFonts(node) ?? []) {
    if (!GENERIC_FAMILIES.has(font) && !fonts.has(font)) {
      console.warn(`${JSON.stringify(font)} font has not been registered!`);
    }
  }

  // Photos sharing a source share one decoded image, in this render and, with
  // a cache in the config, across renders.
  const pending = new Map<string | Uint8Array, Promise<SoneImage>>();
  const load = (src: string | Uint8Array): Promise<SoneImage> => {
    const cached = config?.cache?.get(src);
    if (cached != null) return Promise.resolve(cached);
    let image = pending.get(src);
    if (image == null) {
      image = loadImage(src).then((loaded) => {
        config?.cache?.set(src, loaded);
        return loaded;
      });
      pending.set(src, image);
    }
    return image;
  };

  const root = await compile(node, load);
  if (root == null) throw new Error("Unable to create canvas!");
  const { json, images, styles } = serialize(root);
  const document = await fonts
    .engine()
    .layout(json, images, config?.width, config?.height);
  return { document, root, styles };
}

async function drawWhole(document: NativeDocument, background?: ColorValue) {
  const { width, height } = document;
  const picture = await document.draw(
    [width, height, 0, 0],
    background || undefined,
  );
  const canvas = new SoneCanvas(width, height);
  canvas.add(picture);
  return canvas;
}

function parseMargin(margin: SoneRenderConfig["margin"]) {
  if (margin == null) return { top: 0, right: 0, bottom: 0, left: 0 };
  if (typeof margin === "number")
    return { top: margin, right: margin, bottom: margin, left: margin };
  return {
    top: margin.top ?? 0,
    right: margin.right ?? 0,
    bottom: margin.bottom ?? 0,
    left: margin.left ?? 0,
  };
}

/** Renders with fonts of its own. */
export class Renderer {
  readonly fonts = new FontRegistry();

  async render(node: SoneNode, config?: SoneRenderConfig): Promise<SoneCanvas> {
    const { document } = await layoutNode(this.fonts, node, config);
    try {
      return await drawWhole(document, config?.background);
    } finally {
      document.dispose();
    }
  }

  async renderWithMetadata(node: SoneNode, config?: SoneRenderConfig) {
    const layout = await layoutNode(this.fonts, node, config);
    try {
      const canvas = await drawWhole(layout.document, config?.background);
      return { canvas, metadata: await createMetadata(layout) };
    } finally {
      layout.document.dispose();
    }
  }

  async renderPages(
    node: SoneNode,
    config?: SoneRenderConfig,
  ): Promise<SoneCanvas[]> {
    const margin = parseMargin(config?.margin);
    const documents: NativeDocument[] = [];
    const layout = async (
      target: SoneNode,
      targetConfig: SoneRenderConfig | undefined,
    ) => {
      const { document } = await layoutNode(this.fonts, target, targetConfig);
      documents.push(document);
      return document;
    };

    try {
      // A configured width is the exact canvas width, with the margins inside it.
      // Without one, the canvas is the content plus the margins.
      const content = await layout(
        node,
        config?.width == null
          ? config
          : { ...config, width: config.width - margin.left - margin.right },
      );
      const width = config?.width ?? content.width + margin.left + margin.right;
      const pageHeight = config?.pageHeight ?? content.height;

      // Headers and footers span the full canvas width. One given as a function
      // is laid out once with placeholder numbers to learn its height, then again
      // for every page.
      const bandConfig = { ...config, width, height: undefined };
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
      const header = await band(config?.header);
      const footer = await band(config?.footer);

      const available =
        pageHeight - header.height - footer.height - margin.top - margin.bottom;
      if (available <= 0) return [];

      const starts = [0, ...(await content.breaks(available))];
      const top = header.height + margin.top;
      const hasBands = top > 0 || footer.height > 0 || margin.bottom > 0;

      const bands: (NativeDocument | undefined)[][] = [];
      for (let i = 0; i < starts.length; i++) {
        const info = { pageNumber: i + 1, totalPages: starts.length };
        bands.push([await header.page(info), await footer.page(info)]);
      }

      const drawPage = async (start: number, i: number) => {
        const used = (starts[i + 1] ?? content.height) - start;
        const isLast = i === starts.length - 1;
        const bodyHeight =
          isLast && config?.lastPageHeight === "content" ? used : available;
        const footerTop = top + bodyHeight + margin.bottom;
        const height = footerTop + footer.height;

        const [above, below] = bands[i];
        const layers: Promise<NativePicture>[] = [
          content.draw(
            [
              ...[width, height, margin.left, top - start],
              ...(hasBands ? [top, used] : [0, height]),
            ],
            config?.background || undefined,
          ),
        ];
        if (above != null) {
          layers.push(above.draw([width, height, 0, 0, 0, header.height]));
        }
        if (below != null) {
          const area = [0, footerTop, footerTop, footer.height];
          layers.push(below.draw([width, height, ...area]));
        }
        const canvas = new SoneCanvas(width, height);
        for (const layer of await Promise.all(layers)) canvas.add(layer);
        return canvas;
      };
      return await Promise.all(starts.map(drawPage));
    } finally {
      for (const document of documents) document.dispose();
    }
  }
}

/** The one behind `sone()` and `Font`. */
export const shared = new Renderer();

/**
 * Main rendering function - compiles, layouts, and draws to canvas
 * @param node - root node to render
 * @param config - rendering configuration
 * @returns rendered canvas
 */
export async function render<T = SoneCanvas>(
  node: SoneNode,
  config?: SoneRenderConfig,
): Promise<T> {
  return (await shared.render(node, config)) as unknown as T;
}

/**
 * Like `render`, and also describes where every node ended up.
 * @param node - root node to render
 * @param config - rendering configuration
 */
export async function renderWithMetadata<_T = SoneCanvas>(
  node: SoneNode,
  config?: SoneRenderConfig,
) {
  return shared.renderWithMetadata(node, config);
}

export async function renderPages(
  node: SoneNode,
  config?: SoneRenderConfig,
): Promise<SoneCanvas[]> {
  return shared.renderPages(node, config);
}

/** Node types whose children are part of the metadata. */
const CONTAINERS = new Set<CompiledNode["type"]>([
  "column",
  "grid",
  "row",
  "table",
  "table-row",
  "table-cell",
]);

/** What `Document::metadata` in `engine/document.rs` produces. */
interface Geometry {
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  position: SoneMetadataPosition;
  padding: SoneMetadataPosition;
  margin: SoneMetadataPosition;
  children: Geometry[];
  size?: number;
  textScale?: number;
  blocks?: SoneParagraphBlock[];
}

async function createMetadata({
  document,
  root,
  styles,
}: Layout): Promise<SoneMetadata> {
  const nodes = new Map<number, CompiledNode>();
  const collect = (node: CompiledNode) => {
    nodes.set(node.id, node);
    if (node.type === "text") return;
    for (const child of node.children) collect(child as CompiledNode);
  };
  collect(root);

  const describe = (geometry: Geometry): SoneMetadata => {
    const { id, children, blocks, size, textScale, ...box } = geometry;
    const node = nodes.get(id) as CompiledNode;
    const { type } = node;
    let { props } = node;
    if (blocks != null) {
      props = { ...props, size, textScale, blocks };
      for (const { paragraph } of blocks) {
        for (const line of paragraph.lines) {
          for (const segment of line.segments) {
            const { s: style } = segment as unknown as { s?: number };
            delete (segment as { s?: number }).s;
            segment.props = styles[style ?? -1] ?? props;
          }
        }
      }
    }
    return {
      tag: props.tag,
      type,
      props,
      children:
        type === "text"
          ? (node.children as SoneMetadata["children"])
          : CONTAINERS.has(type)
            ? children.map(describe)
            : [],
      ...box,
    };
  };
  return describe(JSON.parse(await document.metadata()));
}
