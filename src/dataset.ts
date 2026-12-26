/**
 * YOLO and COCO datasets from metadata, for training layout detection.
 */
import type {
  SoneMetadata,
  SoneMetadataBox,
  SoneMetadataLine,
  SoneMetadataNode,
  SoneMetadataTransform,
} from "./render/metadata.ts";

// ── Public types ──────────────────────────────────────────────────────────────

/**
 * Controls how finely bounding boxes are emitted for text nodes.
 *
 * - `"segment"` — one bbox per individual text run (word/glyph cluster)
 * - `"line"`    — one bbox per typeset line (union of its segments)
 * - `"block"`   — one bbox per paragraph block (union of its lines)
 * - `"node"`    — one bbox for the whole layout node (works for all types)
 */
export type YoloGranularity = "segment" | "line" | "block" | "node";

/**
 * Broad category used to filter which node types are included.
 *
 * - `"text"`   — TextNode
 * - `"photo"`  — PhotoNode / ImageNode
 * - `"layout"` — Column, Row, Grid, Table, Path, ClipGroup, …
 */
export type YoloNodeType = "text" | "photo" | "layout";

export interface YoloExportOptions {
  /**
   * Granularity at which bboxes are emitted for text nodes.
   * Non-text nodes always emit at node level regardless of this setting.
   * @default "node"
   */
  granularity?: YoloGranularity;

  /**
   * Node types to include. Mix and match freely.
   * @default ["text", "photo", "layout"]
   */
  include?: YoloNodeType[];

  /**
   * Class name assigned to nodes/segments that carry no `.tag()`.
   * Pass `null` to silently skip untagged items.
   * @default "__unlabeled__"
   */
  catchAllClass?: string | null;
}

/** A single bounding box entry in the dataset. */
export interface YoloBox {
  /** Numeric class ID (auto-assigned, sorted alphabetically by class name). */
  classId: number;
  /** Human-readable class name. */
  className: string;
  /** Normalised center-x  [0, 1] */
  cx: number;
  /** Normalised center-y  [0, 1] */
  cy: number;
  /** Normalised width     [0, 1] */
  w: number;
  /** Normalised height    [0, 1] */
  h: number;
  /** Absolute pixel left edge */
  x: number;
  /** Absolute pixel top edge */
  y: number;
  /** Absolute pixel width */
  pixelWidth: number;
  /** Absolute pixel height */
  pixelHeight: number;
}

export interface YoloDatasetJSON {
  imageWidth: number;
  imageHeight: number;
  /** Class-name → class-ID mapping. */
  classes: Record<string, number>;
  boxes: YoloBox[];
}

export interface YoloDataset {
  /** Class-name → class-ID mapping (auto-assigned, sorted alphabetically). */
  classes: Map<string, number>;
  /** All bounding boxes ordered by document depth (top-to-bottom tree walk). */
  boxes: YoloBox[];
  /** Image width in pixels (derived from root metadata). */
  imageWidth: number;
  /** Image height in pixels (derived from root metadata). */
  imageHeight: number;
  /**
   * Serialise to YOLO `.txt` format.
   * Each line: `classId cx cy w h` (normalised floats, space-separated).
   */
  toTxt(): string;
  /** Serialise to a plain JSON-safe object. */
  toJSON(): YoloDatasetJSON;
}

// ── Internal helpers ──────────────────────────────────────────────────────────

interface ResolvedOptions {
  granularity: YoloGranularity;
  include: YoloNodeType[];
  catchAllClass: string | null;
}

function nodeKind(type: string): YoloNodeType {
  if (type === "text") return "text";
  if (type === "photo" || type === "image") return "photo";
  return "layout";
}

/** The box around all visible text of some lines. */
function union(lines: SoneMetadataLine[]): SoneMetadataBox | null {
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const [segments] of lines) {
    for (const [, x, y, width, height] of segments) {
      if (width <= 0 || height <= 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + width);
      maxY = Math.max(maxY, y + height);
    }
  }
  return maxX < minX ? null : [minX, minY, maxX - minX, maxY - minY];
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function makeBox(
  className: string,
  classId: number,
  [x, y, width, height]: SoneMetadataBox,
  iw: number,
  ih: number,
): YoloBox {
  return {
    classId,
    className,
    x,
    y,
    pixelWidth: width,
    pixelHeight: height,
    cx: clamp01((x + width / 2) / iw),
    cy: clamp01((y + height / 2) / ih),
    w: clamp01(width / iw),
    h: clamp01(height / ih),
  };
}

/** Apply `inner` first, and then `outer`. */
function combine(
  outer: SoneMetadataTransform | undefined,
  inner: SoneMetadataTransform | undefined,
): SoneMetadataTransform | undefined {
  if (outer == null || inner == null) return outer ?? inner;
  const [a, b, c, d, e, f] = outer;
  const [a2, b2, c2, d2, e2, f2] = inner;
  return [
    a * a2 + c * b2,
    b * a2 + d * b2,
    a * c2 + c * d2,
    b * c2 + d * d2,
    a * e2 + c * f2 + e,
    b * e2 + d * f2 + f,
  ];
}

/** The box around another one once that is transformed. */
function transformed(
  [x, y, width, height]: SoneMetadataBox,
  [a, b, c, d, e, f]: SoneMetadataTransform,
): SoneMetadataBox {
  const corners = [x, x + width].flatMap((x) =>
    [y, y + height].map((y) => [a * x + c * y + e, b * x + d * y + f]),
  );
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  return [left, top, Math.max(...xs) - left, Math.max(...ys) - top];
}

/** Every node with what it is drawn through, parents before their children. */
function* walk(
  node: SoneMetadataNode,
  parent?: SoneMetadataTransform,
): Generator<[SoneMetadataNode, SoneMetadataTransform | undefined]> {
  const transform = combine(parent, node.transform);
  yield [node, transform];
  for (const child of node.children ?? []) yield* walk(child, transform);
}

/** A tag, and the box it applies to. Without a box it only names a class. */
type Item = [tag: string | undefined, box: SoneMetadataBox | null];

function textItems(
  { tag, paragraphs = [] }: SoneMetadataNode,
  granularity: YoloGranularity,
  styles: SoneMetadata["styles"],
): Item[] {
  if (granularity === "block") {
    return paragraphs.map(([lines]) => [tag, union(lines)]);
  }
  const lines = paragraphs.flatMap(([lines]) => lines);
  if (granularity === "line") {
    return lines.map((line) => [tag, union([line])]);
  }
  const items: Item[] = [];
  for (const [segments] of lines) {
    for (const [text, x, y, width, height, , style = -1] of segments) {
      if (text === "") continue; // the gap of a tab
      items.push([
        styles?.[style]?.tag ?? tag,
        text.trim() === "" ? null : [x, y, width, height],
      ]);
    }
  }
  return items;
}

function collectItems(
  metadata: SoneMetadata,
  { granularity, include }: ResolvedOptions,
): Item[] {
  const items: Item[] = [];
  for (const [node, transform] of walk(metadata)) {
    const kind = nodeKind(node.type);
    if (!include.includes(kind)) continue;
    const found: Item[] = [];
    if (kind !== "text" || granularity === "node") {
      found.push([node.tag, node.box]);
    } else {
      if (granularity !== "segment" || !node.paragraphs?.length) {
        found.push([node.tag, null]);
      }
      found.push(...textItems(node, granularity, metadata.styles));
    }
    for (const [tag, box] of found) {
      const drawn = box && transform ? transformed(box, transform) : box;
      items.push([tag, drawn]);
    }
  }
  return items;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Transform a `SoneMetadata` tree into a YOLO bounding-box dataset.
 *
 * @example
 * ```ts
 * // Node-level, all types (default)
 * const ds = toYoloDataset(metadata);
 * console.log(ds.toTxt());
 *
 * // Segment-level for tagged text only, skip untagged
 * const ds = toYoloDataset(metadata, {
 *   granularity: "segment",
 *   include: ["text"],
 *   catchAllClass: null,
 * });
 *
 * // Document layout analysis: section / total / margin-row classes
 * const ds = toYoloDataset(metadata, {
 *   granularity: "line",
 *   include: ["text", "photo"],
 *   catchAllClass: "content",
 * });
 *
 * // Write files
 * await fs.writeFile("labels.txt", ds.toTxt());
 * await fs.writeFile("labels.json", JSON.stringify(ds.toJSON(), null, 2));
 * ```
 */
export function toYoloDataset(
  metadata: SoneMetadata,
  options: YoloExportOptions = {},
): YoloDataset {
  const opts: ResolvedOptions = {
    granularity: options.granularity ?? "node",
    include: options.include ?? ["text", "photo", "layout"],
    catchAllClass:
      options.catchAllClass !== undefined
        ? options.catchAllClass
        : "__unlabeled__",
  };

  const items = collectItems(metadata, opts);
  const nameOf = (tag: string | undefined) => tag || opts.catchAllClass;

  // Assign IDs alphabetically for determinism
  const names = new Set(items.map(([tag]) => nameOf(tag)));
  const classes = new Map<string, number>();
  for (const name of [...names].filter((name) => name != null).sort()) {
    classes.set(name, classes.size);
  }

  const [, , iw, ih] = metadata.box;
  const boxes: YoloBox[] = [];
  for (const [tag, box] of items) {
    const name = nameOf(tag);
    if (name == null || box == null || box[2] <= 0 || box[3] <= 0) continue;
    boxes.push(makeBox(name, classes.get(name) as number, box, iw, ih));
  }

  return {
    classes,
    boxes,
    imageWidth: iw,
    imageHeight: ih,
    toTxt() {
      return boxes
        .map(
          (b) =>
            `${b.classId} ${b.cx.toFixed(6)} ${b.cy.toFixed(6)} ${b.w.toFixed(6)} ${b.h.toFixed(6)}`,
        )
        .join("\n");
    },
    toJSON(): YoloDatasetJSON {
      return {
        imageWidth: iw,
        imageHeight: ih,
        classes: Object.fromEntries(classes),
        boxes,
      };
    },
  };
}

// ── COCO types ────────────────────────────────────────────────────────────────

export interface CocoExportOptions extends YoloExportOptions {
  /**
   * Numeric ID assigned to the image entry.
   * @default 1
   */
  imageId?: number;
  /**
   * File name recorded in the image entry.
   * @default "image.jpg"
   */
  fileName?: string;
  /**
   * `supercategory` field written to every category entry.
   * @default "layout"
   */
  supercategory?: string;
}

export interface CocoImage {
  id: number;
  file_name: string;
  width: number;
  height: number;
}

export interface CocoAnnotation {
  /** 1-based annotation ID. */
  id: number;
  image_id: number;
  category_id: number;
  /** Absolute pixel bbox: [x, y, width, height] (top-left origin). */
  bbox: [number, number, number, number];
  /** Bbox area in pixels². */
  area: number;
  /** Segmentation polygons (empty — bbox-only dataset). */
  segmentation: number[][];
  iscrowd: 0 | 1;
}

export interface CocoCategory {
  /** 1-based category ID. */
  id: number;
  name: string;
  supercategory: string;
}

export interface CocoDatasetJSON {
  images: CocoImage[];
  annotations: CocoAnnotation[];
  categories: CocoCategory[];
}

export interface CocoDataset {
  images: CocoImage[];
  annotations: CocoAnnotation[];
  /** Categories sorted by ID (1-based, alphabetical by name). */
  categories: CocoCategory[];
  /** Serialise to a plain JSON-safe object ready for `JSON.stringify`. */
  toJSON(): CocoDatasetJSON;
}

/**
 * Transform a `SoneMetadata` tree into a COCO bounding-box dataset.
 *
 * Reuses the same granularity / include / catchAllClass options as
 * `toYoloDataset`. Category IDs are 1-based and assigned alphabetically.
 * Bbox coordinates are absolute pixels in `[x, y, width, height]` format.
 *
 * @example
 * ```ts
 * const { metadata } = await sone(root).canvasWithMetadata();
 *
 * const ds = toCocoDataset(metadata, {
 *   granularity: "line",
 *   include: ["text", "photo"],
 *   catchAllClass: "content",
 *   fileName: "invoice-001.jpg",
 * });
 *
 * await fs.writeFile("annotations.json", JSON.stringify(ds.toJSON(), null, 2));
 * ```
 */
export function toCocoDataset(
  metadata: SoneMetadata,
  options: CocoExportOptions = {},
): CocoDataset {
  const imageId = options.imageId ?? 1;
  const fileName = options.fileName ?? "image.jpg";
  const supercategory = options.supercategory ?? "layout";

  // Reuse YOLO extraction — absolute pixel coords live on every YoloBox
  const ds = toYoloDataset(metadata, {
    granularity: options.granularity,
    include: options.include,
    catchAllClass: options.catchAllClass,
  });

  // Categories: 1-based IDs, sorted by the 0-based YOLO ID for consistency
  const categories: CocoCategory[] = [...ds.classes.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([name, id]) => ({ id: id + 1, name, supercategory }));

  // Annotations: 1-based IDs, absolute pixel bbox
  const annotations: CocoAnnotation[] = ds.boxes.map((b, i) => ({
    id: i + 1,
    image_id: imageId,
    category_id: b.classId + 1,
    bbox: [b.x, b.y, b.pixelWidth, b.pixelHeight],
    area: b.pixelWidth * b.pixelHeight,
    segmentation: [],
    iscrowd: 0,
  }));

  const images: CocoImage[] = [
    {
      id: imageId,
      file_name: fileName,
      width: ds.imageWidth,
      height: ds.imageHeight,
    },
  ];

  return {
    images,
    annotations,
    categories,
    toJSON(): CocoDatasetJSON {
      return { images, annotations, categories };
    },
  };
}
