/**
 * Rendering: resolve the tree, lay it out and draw it in the engine, and put
 * pages together.
 */

import { SoneCanvas } from "../canvas/canvas.ts";
import type { SoneImage } from "../canvas/image.ts";
import { GENERIC_FAMILIES } from "../engine/fonts.ts";
import { ready } from "../engine/load.ts";
import type { NativeDocument } from "../engine/types.ts";
import type { ColorValue, SoneNode, SpanProps } from "../nodes/index.ts";
import { type CompiledNode, compile, findFonts } from "./compile.ts";
import type {
  SoneMetadata,
  SoneMetadataPosition,
  SoneParagraphBlock,
} from "./metadata.ts";
import { fonts, loadImage } from "./resources.ts";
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
  const document = fonts
    .engine()
    .layout(json, images, config?.width, config?.height);
  return { document, root, styles };
}

function drawWhole(document: NativeDocument, background?: ColorValue) {
  const canvas = new SoneCanvas(document.width, document.height);
  const page = [document.width, document.height, 0, 0];
  canvas.add(fonts.engine().draw(document, page, background || undefined));
  return canvas;
}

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
  const { document } = await layoutNode(node, config);
  try {
    return drawWhole(document, config?.background) as unknown as T;
  } finally {
    document.dispose();
  }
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
  const layout = await layoutNode(node, config);
  try {
    const canvas = drawWhole(layout.document, config?.background);
    return { canvas, metadata: createMetadata(layout) };
  } finally {
    layout.document.dispose();
  }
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

export async function renderPages(
  node: SoneNode,
  config?: SoneRenderConfig,
): Promise<SoneCanvas[]> {
  const margin = parseMargin(config?.margin);
  const documents: NativeDocument[] = [];
  const layout = async (
    target: SoneNode,
    targetConfig: SoneRenderConfig | undefined,
  ) => {
    const { document } = await layoutNode(target, targetConfig);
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

    const starts = [0, ...content.breaks(available)];
    const top = header.height + margin.top;
    const hasBands = top > 0 || footer.height > 0 || margin.bottom > 0;
    const canvases: SoneCanvas[] = [];

    for (let i = 0; i < starts.length; i++) {
      const isLast = i === starts.length - 1;
      const info = { pageNumber: i + 1, totalPages: starts.length };
      const used = (starts[i + 1] ?? content.height) - starts[i];
      const bodyHeight =
        isLast && config?.lastPageHeight === "content" ? used : available;
      const footerTop = top + bodyHeight + margin.bottom;
      const canvas = new SoneCanvas(width, footerTop + footer.height);

      const draw = (
        document: NativeDocument,
        x: number,
        y: number,
        clip: [top: number, height: number],
        background?: ColorValue,
      ) =>
        canvas.add(
          fonts
            .engine()
            .draw(
              document,
              [canvas.width, canvas.height, x, y, ...clip],
              background || undefined,
            ),
        );

      draw(
        content,
        margin.left,
        top - starts[i],
        hasBands ? [top, used] : [0, canvas.height],
        config?.background,
      );
      const above = await header.page(info);
      if (above != null) draw(above, 0, 0, [0, header.height]);
      const below = await footer.page(info);
      if (below != null) draw(below, 0, footerTop, [footerTop, footer.height]);
      canvases.push(canvas);
    }
    return canvases;
  } finally {
    for (const document of documents) document.dispose();
  }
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

function createMetadata({ document, root, styles }: Layout): SoneMetadata {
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
  return describe(JSON.parse(document.metadata()));
}
