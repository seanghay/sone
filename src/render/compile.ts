/**
 * Resolving a node tree before layout: inherited text styling, list markers,
 * CSS strings and images. The input is not modified, so a node can be rendered
 * more than once.
 */

import type { SoneImage } from "../canvas/image.ts";
import { type GradientNode, isColor } from "../css/gradient.ts";
import { type CssShadowProperties, parseShadow } from "../css/shadow.ts";
import { engine } from "../engine/load.ts";
import {
  type ColorValue,
  Column,
  type DefaultTextProps,
  type FontValue,
  type ListNode,
  type PhotoNode,
  type SoneNode,
  type SpanNode,
  type SpanProps,
  type TableNode,
  Text,
  type TextNode,
  type TextProps,
} from "../nodes/index.ts";

/**
 * Default text styling properties used as fallbacks
 */
export const DEFAULT_TEXT_PROPS: DefaultTextProps = {
  size: 11,
  color: "black",
  font: ["sans-serif"],
  style: "normal",
  weight: 400,
  letterSpacing: 0,
  textScale: 1,
  nowrap: false,
  maxLines: Number.NaN,
  lineBreak: "greedy",
  textOverflow: "clip",
  lineHeight: Number.NaN,
  paragraphSpacing: 0,
  indentSize: 0,
  hangingIndentSize: 0,
  align: "left",
  strokeColor: "black",
  strokeWidth: 0,
  wordSpacing: 0,
  blocks: [],
  offsetY: 0,
  underline: 0,
  underlineColor: null,
  overline: 0,
  overlineColor: null,
  lineThrough: 0,
  lineThroughColor: null,
  highlightColor: null,
  dropShadows: [],
  autofit: false,
  minSize: Number.NaN,
  maxSize: Number.NaN,
  minTextScale: Number.NaN,
  tabStops: [],
  tabLeader: "",
  orientation: 0,
  clipImage: undefined,
};

/** A resolved node. `text-default` nodes are gone and `children` has no gaps. */
export interface CompiledNode {
  id: number;
  type: Exclude<NonNullable<SoneNode>["type"], "text-default">;
  // biome-ignore lint/suspicious/noExplicitAny: depends on the node type
  props: Record<string, any>;
  children: Array<CompiledNode | SpanNode | string>;
}

/** Props a span takes from its text node unless it sets them itself. */
const INHERITED = [
  "size",
  "color",
  "font",
  "style",
  "weight",
  "letterSpacing",
  "wordSpacing",
  "textScale",
  "fontVariations",
  "strokeColor",
  "strokeWidth",
  "underline",
  "underlineColor",
  "overline",
  "overlineColor",
  "lineThrough",
  "lineThroughColor",
  "highlightColor",
  "dropShadows",
] as const satisfies ReadonlyArray<keyof SpanProps>;

const FILTERS = new Set([
  "blur",
  "brightness",
  "contrast",
  "drop-shadow",
  "grayscale",
  "hue-rotate",
  "invert",
  "opacity",
  "saturate",
  "sepia",
]);
const warnedFilters = new Set<string>();

function warnAboutFilters(filters: string[]): void {
  for (const filter of filters) {
    for (const [, name] of filter.matchAll(/([a-z-]+)\s*\(/gi)) {
      const key = name.toLowerCase();
      if (FILTERS.has(key) || warnedFilters.has(key)) continue;
      warnedFilters.add(key);
      console.warn(`[sone] Unsupported CSS filter function: ${key}()`);
    }
  }
}

function assignPresent(target: SpanProps, source: SpanProps): void {
  const inherited = target.fontVariations;
  for (const [key, value] of Object.entries(source)) {
    if (value != null) (target as Record<string, unknown>)[key] = value;
  }
  // Setting one axis keeps the others.
  if (inherited != null && source.fontVariations != null) {
    target.fontVariations = { ...inherited, ...source.fontVariations };
  }
}

const parseGradients = (source: string): GradientNode[] =>
  JSON.parse(engine().parseGradients(source));

function resolveMarker(
  listStyle: string | undefined,
  index: number,
  startIndex: number,
): string {
  switch (listStyle ?? "disc") {
    case "disc":
      return "•";
    case "circle":
      return "◦";
    case "square":
      return "▪";
    case "decimal":
      return `${startIndex + index}.`;
    case "dash":
      return "–";
    case "none":
      return "";
    default:
      return listStyle as string;
  }
}

function configurePhotoProps(node: PhotoNode, image: SoneImage) {
  const props = node.props;
  const ratio = image.width / image.height;

  if (props.preserveAspectRatio) {
    if (typeof props.width === "number" && typeof props.height !== "number") {
      props.height = Math.round(props.width / ratio);
    }

    if (typeof props.height === "number" && typeof props.width !== "number") {
      props.width = Math.round(props.height * ratio);
    }
  }

  if (props.width == null) props.width = image.width;
  if (props.height == null) props.height = image.height;
  props.image = image;
}

/** Expand any CSS shadow strings in a list into parsed shadow properties. */
function resolveShadowList(
  list: Array<CssShadowProperties | string>,
): CssShadowProperties[] {
  const items: CssShadowProperties[] = [];
  for (const item of list) {
    if (typeof item === "string") items.push(...parseShadow(item));
    else items.push(item);
  }
  return items;
}

/** Parse a string `color` prop into a gradient descriptor; leave plain colors. */
function resolveGradientColor(props: {
  color?: ColorValue | GradientNode[];
}): void {
  if (typeof props.color === "string" && !isColor(props.color)) {
    props.color = parseGradients(props.color);
  }
}

/** The list's items with a marker placed in front of each one's content. */
function withMarkers(node: ListNode): ListNode["children"] {
  const {
    listStyle,
    startIndex = 1,
    markerGap = 8,
    markerOffset = 0,
  } = node.props;

  const marker = (index: number): TextNode => {
    if (typeof listStyle === "function") return Text(listStyle(index));
    if (listStyle != null && typeof listStyle === "object") {
      const children = listStyle.children.replace(
        "{}",
        `${startIndex + index}`,
      );
      return Text({ ...listStyle, children });
    }
    return Text(resolveMarker(listStyle, index, startIndex));
  };

  let index = 0;
  return node.children.map((item) => {
    if (item == null) return item;
    const markerNode = marker(index++);
    markerNode.props.nowrap = true;
    if (markerOffset !== 0) {
      markerNode.props.marginTop = markerOffset;
      markerNode.props.marginBottom = markerOffset;
    }

    // Take the first text's line height, so that the marker sits on the
    // baseline of the content's first line.
    const first = item.children.find(
      (child): child is TextNode =>
        child?.type === "text" &&
        child.props.lineHeight != null &&
        !Number.isNaN(child.props.lineHeight),
    );
    if (first != null) markerNode.props.lineHeight = first.props.lineHeight;

    return {
      ...item,
      children: [markerNode, Column(...item.children).flex(1)],
      props: {
        ...item.props,
        flexDirection: item.props.flexDirection ?? "row",
        gap: item.props.gap ?? markerGap,
        alignItems: item.props.alignItems ?? "flex-start",
      },
    };
  });
}

/** Fill in the padding that a table's `spacing` gives to cells without one. */
function applyCellSpacing(
  table: CompiledNode,
  spacing: NonNullable<TableNode["props"]["spacing"]>,
): void {
  const [x, y = x] = spacing;
  for (const row of table.children as CompiledNode[]) {
    for (const { props } of row.children as CompiledNode[]) {
      props.paddingLeft ??= x;
      props.paddingRight ??= x;
      props.paddingTop ??= y;
      props.paddingBottom ??= y;
    }
  }
}

/**
 * Resolve a node tree for layout.
 * @param root - root node to compile
 * @param loadImage - resolves a photo's source; may be asynchronous
 */
export async function compile(
  root: SoneNode,
  loadImage: (src: string | Uint8Array) => Promise<SoneImage>,
): Promise<CompiledNode | undefined> {
  let nextId = 0;
  const loading: Promise<void>[] = [];

  const photo = (node: PhotoNode): CompiledNode | undefined => {
    const src = node.props.src as unknown;
    if (typeof src !== "string" && !(src instanceof Uint8Array)) return;
    const compiled = {
      id: nextId++,
      type: node.type,
      props: { ...node.props },
      children: [],
    };
    loading.push(
      loadImage(src).then((image) =>
        configurePhotoProps(compiled as unknown as PhotoNode, image),
      ),
    );
    return compiled;
  };

  const backgrounds = (list: Array<ColorValue | PhotoNode | GradientNode>) =>
    list.flatMap((item): unknown[] => {
      if (typeof item === "string") {
        return isColor(item) ? [item] : parseGradients(item);
      }
      if (item.type !== "photo") return [item];
      const compiled = photo(item);
      return compiled == null ? [] : [compiled];
    });

  const text = (
    node: TextNode,
    defaults: DefaultTextProps,
    props: CompiledNode["props"],
  ): CompiledNode["children"] => {
    props.flexShrink ??= 1;
    props.boxSizing ??= "content-box";
    const own = { ...props };
    Object.assign(props, defaults);
    assignPresent(props, own);
    if (Array.isArray(props.dropShadows)) {
      props.dropShadows = resolveShadowList(props.dropShadows);
    }
    resolveGradientColor(props);
    if (props.clipImage != null) props.clipImage = photo(props.clipImage);

    return node.children.map((child) => {
      if (typeof child === "string") return child;
      const spanProps: SpanProps = {};
      for (const key of INHERITED) {
        const value = (props as TextProps)[key];
        if (value != null) Object.assign(spanProps, { [key]: value });
      }
      const inherited = spanProps.fontVariations;
      Object.assign(spanProps, child.props);
      if (inherited != null) {
        spanProps.fontVariations = {
          ...inherited,
          ...child.props.fontVariations,
        };
      }
      if (Array.isArray(spanProps.dropShadows)) {
        spanProps.dropShadows = resolveShadowList(spanProps.dropShadows);
      }
      resolveGradientColor(spanProps);
      return { ...child, props: spanProps };
    });
  };

  const visit = (
    node: SoneNode,
    defaults: DefaultTextProps,
  ): CompiledNode[] => {
    if (node == null) return [];
    if (node.type === "text-default") {
      const inherited = { ...defaults };
      assignPresent(inherited, node.props);
      return node.children.flatMap((child) => visit(child, inherited));
    }

    if (node.type === "photo") {
      const compiled = photo(node);
      if (compiled == null) return [];
      decorate(compiled.props);
      return [compiled];
    }

    const props: CompiledNode["props"] = { ...node.props };
    const compiled: CompiledNode = {
      id: nextId++,
      type: node.type,
      props,
      children: [],
    };
    decorate(props);

    switch (node.type) {
      case "text":
        compiled.children = text(node, defaults, props);
        return [compiled];
      case "path":
        if (node.props.d) props.bounds = engine().pathBounds(node.props.d);
        return [compiled];
      case "row":
      case "table-row":
        props.flexDirection ??= "row";
        break;
      case "list":
        props.flexDirection ??= "column";
        break;
    }

    const children: SoneNode[] =
      node.type === "list" ? withMarkers(node) : node.children;
    compiled.children = children.flatMap((child) => visit(child, defaults));
    if (node.type === "table" && Array.isArray(node.props.spacing)) {
      applyCellSpacing(compiled, node.props.spacing);
    }
    return [compiled];
  };

  /** Props any kind of node can have. */
  const decorate = (props: CompiledNode["props"]) => {
    if (Array.isArray(props.shadows)) {
      props.shadows = resolveShadowList(props.shadows);
    }
    if (Array.isArray(props.background)) {
      props.background = backgrounds(props.background);
    }
    if (Array.isArray(props.filters)) warnAboutFilters(props.filters);
  };

  const [compiled] = visit(root, DEFAULT_TEXT_PROPS);
  await Promise.all(loading);
  return compiled;
}

/**
 * Extract all fonts used in a node tree for preloading
 * @param node - node to scan for font usage
 * @returns set of font names used
 */
export function findFonts(node: SoneNode): Set<FontValue> | undefined {
  if (node == null) return;
  if (node.type === "photo") return;
  if (node.type === "path") return;

  if (node.type === "text") {
    const fonts = new Set<FontValue>();

    for (const span of node.children) {
      if (typeof span === "string") continue;
      if (span.props.font != null) {
        for (const font of span.props.font) {
          fonts.add(font);
        }
      }
    }

    if (node.props.font != null) {
      for (const font of node.props.font) {
        fonts.add(font);
      }
    }

    return fonts;
  }

  const fonts = new Set<FontValue>();

  for (const child of node.children) {
    const values = findFonts(child);
    if (values == null) continue;
    for (const value of values) {
      fonts.add(value);
    }
  }

  return fonts;
}
