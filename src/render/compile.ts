/**
 * Resolving a node tree before layout: inherited text styling, list markers,
 * CSS strings and images. The input is not modified, so a node can be rendered
 * more than once.
 */

import type { SoneImage } from "../canvas/image.ts";
import { type GradientNode, isGradient } from "../css/gradient.ts";
import {
  absolute,
  type LengthPercentage,
  lengthOf,
  toPixels,
} from "../css/units.ts";
import { engine } from "../engine/load.ts";
import {
  type BackgroundValue,
  type ColorValue,
  Column,
  type DefaultTextProps,
  type FontValue,
  type ListNode,
  type PhotoNode,
  type PlacedBackground,
  type SoneNode,
  type SpanNode,
  type SpanProps,
  type TableNode,
  Text,
  type TextNode,
  type TextProps,
} from "../nodes/index.ts";
import { caseChanger } from "./case.ts";

/** Text properties once the font size is known. */
type ResolvedTextProps = DefaultTextProps & { size: number };

/**
 * Default text styling properties used as fallbacks
 */
export const DEFAULT_TEXT_PROPS: ResolvedTextProps = {
  size: 11,
  color: "black",
  font: ["sans-serif"],
  style: "normal",
  weight: 400,
  letterSpacing: 0,
  textScale: 1,
  maxLines: Number.NaN,
  textWrap: "wrap",
  textOverflow: "clip",
  lineHeight: Number.NaN,
  paragraphSpacing: 0,
  indentSize: 0,
  hangingIndentSize: 0,
  align: "left",
  strokeColor: "black",
  strokeWidth: 0,
  wordSpacing: 0,
  offsetY: 0,
  textTransform: "none",
  script: "normal",
  underline: 0,
  underlineColor: null,
  underlineStyle: "solid",
  overline: 0,
  overlineColor: null,
  overlineStyle: "solid",
  lineThrough: 0,
  lineThroughColor: null,
  lineThroughStyle: "solid",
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

/** Props that text in a box among text takes from the text around it. */
const INHERITED_BY_BOXES = [
  "size",
  "color",
  "font",
  "style",
  "weight",
  "letterSpacing",
  "wordSpacing",
  "textScale",
  "fontVariations",
  "fontFeatures",
  "textTransform",
  "strokeColor",
  "strokeWidth",
  "dropShadows",
] as const satisfies ReadonlyArray<keyof SpanProps>;

/** Props a span takes from its text node unless it sets them itself. */
const INHERITED = [
  ...INHERITED_BY_BOXES,
  "script",
  "underline",
  "underlineColor",
  "underlineStyle",
  "underlineOffset",
  "overline",
  "overlineColor",
  "overlineStyle",
  "lineThrough",
  "lineThroughColor",
  "lineThroughStyle",
  "highlightColor",
] as const satisfies ReadonlyArray<keyof SpanProps>;

/** Props that are, or contain, CSS lengths. */
const WITH_LENGTHS = new Set([
  "autoColumns",
  "autoRows",
  "backdropFilter",
  "background",
  "borderBlockWidth",
  "borderBottomWidth",
  "borderEndWidth",
  "borderInlineWidth",
  "borderLeftWidth",
  "borderRightWidth",
  "borderStartWidth",
  "borderTopWidth",
  "borderWidth",
  "bottom",
  "cellSpacing",
  "clipPath",
  "color",
  "columnGap",
  "columns",
  "cornerRadius",
  "dropShadows",
  "end",
  "fill",
  "filters",
  "flexBasis",
  "gap",
  "hangingIndentSize",
  "height",
  "indentSize",
  "inset",
  "insetBlock",
  "insetInline",
  "left",
  "letterSpacing",
  "lineThrough",
  "margin",
  "marginBlock",
  "marginBottom",
  "marginEnd",
  "marginInline",
  "marginLeft",
  "marginRight",
  "marginStart",
  "marginTop",
  "mask",
  "maxHeight",
  "maxSize",
  "maxWidth",
  "minHeight",
  "minSize",
  "minWidth",
  "objectPosition",
  "offsetY",
  "outlineOffset",
  "outlineWidth",
  "overline",
  "padding",
  "paddingBlock",
  "paddingBottom",
  "paddingEnd",
  "paddingInline",
  "paddingLeft",
  "paddingRight",
  "paddingStart",
  "paddingTop",
  "paragraphSpacing",
  "position",
  "right",
  "roundCorners",
  "rowGap",
  "rows",
  "shadows",
  "size",
  "start",
  "strokeDashArray",
  "strokeDashOffset",
  "strokeWidth",
  "tabStops",
  "top",
  "transformOrigin",
  "translateX",
  "translateY",
  "underline",
  "underlineOffset",
  "width",
  "wordSpacing",
]);

/** Turn `em` and `rem` into pixels. `em` is the size of the node's own text. */
function resolveUnits(
  props: Record<string, unknown>,
  em: number,
  rem: number,
): void {
  const resolve = (value: unknown) =>
    typeof value === "string" ? toPixels(value, em, rem) : value;
  for (const [key, value] of Object.entries(props)) {
    if (!WITH_LENGTHS.has(key)) continue;
    if (Array.isArray(value)) {
      if (value.some((item) => typeof item === "string")) {
        props[key] = value.map(resolve);
      }
    } else if (typeof value === "string") {
      // Tracking follows the size that autofit chooses.
      if (key === "letterSpacing" && /^[-+\d.]+em$/.test(value.trim()))
        continue;
      props[key] = resolve(value);
    }
  }
}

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

/** What is inherited: a direction means something else for a whole text. */
type Inheritable = Omit<SpanProps, "direction">;

function assign(target: Inheritable, source: Inheritable): void {
  const { fontVariations, fontFeatures } = target;
  Object.assign(target, source);
  // Setting one axis or feature keeps the others.
  if (fontVariations != null) {
    target.fontVariations = { ...fontVariations, ...source.fontVariations };
  }
  if (fontFeatures != null) {
    target.fontFeatures = { ...fontFeatures, ...source.fontFeatures };
  }
}

function assignPresent(target: Inheritable, source: Inheritable): void {
  const present = Object.entries(source).filter(([, value]) => value != null);
  assign(target, Object.fromEntries(present));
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
  props.width = absolute(props.width);
  props.height = absolute(props.height);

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

/** Parse a string `color` prop into a gradient descriptor; leave plain colors. */
function resolveGradientColor(props: {
  color?: ColorValue | GradientNode[];
}): void {
  if (typeof props.color === "string" && isGradient(props.color)) {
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
    markerNode.props.textWrap = "nowrap";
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

/** Fill in the padding that `cellSpacing` gives to cells without one. */
function applyCellSpacing(
  table: CompiledNode,
  spacing: NonNullable<TableNode["props"]["cellSpacing"]>,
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

  const sizeOf = (
    size: LengthPercentage | undefined,
    inherited: number,
  ): number => {
    if (size == null) return inherited;
    if (typeof size === "number") return size;
    return lengthOf(toPixels(size, inherited, rem), inherited);
  };
  let rem = DEFAULT_TEXT_PROPS.size;
  if (root?.type === "text-default") rem = sizeOf(root.props.size, rem);

  const photo = (node: PhotoNode, em: number): CompiledNode | undefined => {
    const src = node.props.src as unknown;
    if (typeof src !== "string" && !(src instanceof Uint8Array)) return;
    const compiled = {
      id: nextId++,
      type: node.type,
      props: { ...node.props },
      children: [],
    };
    decorate(compiled.props, em);
    loading.push(
      loadImage(src).then((image) =>
        configurePhotoProps(compiled as unknown as PhotoNode, image),
      ),
    );
    return compiled;
  };

  const backgrounds = (list: BackgroundValue[], em: number): unknown[] =>
    list.flatMap((item): unknown[] => {
      if (typeof item === "string") {
        return isGradient(item) ? parseGradients(item) : [item];
      }
      if ("image" in item && !("type" in item)) {
        const { image, ...place } = item;
        resolveUnits(place, em, rem);
        const source =
          typeof image === "string" ? toPixels(image, em, rem) : image;
        return backgrounds([source], em).map((image) => ({ ...place, image }));
      }
      const node = item as Exclude<typeof item, PlacedBackground>;
      if (node.type !== "photo") return [node];
      const compiled = photo(node, em);
      return compiled == null ? [] : [compiled];
    });

  const text = (
    node: TextNode,
    defaults: ResolvedTextProps,
    props: CompiledNode["props"],
  ): CompiledNode["children"] => {
    props.flexShrink ??= 1;
    props.boxSizing ??= "content-box";
    const own = { ...props };
    Object.assign(props, defaults);
    assignPresent(props, own);
    resolveGradientColor(props);
    if (props.clipImage != null) {
      props.clipImage = photo(props.clipImage, props.size);
    }

    const inherit = (keys: ReadonlyArray<keyof SpanProps>): SpanProps => {
      const out: SpanProps = {};
      for (const key of keys) {
        const value = (props as TextProps)[key];
        if (value != null) Object.assign(out, { [key]: value });
      }
      return out;
    };
    const changesCase =
      props.textTransform !== "none" ||
      node.children.some(
        (child) =>
          typeof child === "object" &&
          child.type === "span" &&
          child.props.textTransform != null,
      );
    let change = changesCase ? caseChanger() : (text: string) => text;

    return node.children.flatMap((child): CompiledNode["children"] => {
      if (typeof child === "string")
        return [change(child, props.textTransform)];
      if (child.type !== "span") {
        // A box ends a word.
        if (changesCase) change = caseChanger();
        const inherited = { ...defaults, ...inherit(INHERITED_BY_BOXES) };
        return visit(child, inherited as ResolvedTextProps);
      }
      const spanProps = inherit(INHERITED);
      const size = sizeOf(child.props.size, props.size);
      const own: SpanProps = { ...child.props };
      if (own.size != null) own.size = size;
      resolveUnits(own as Record<string, unknown>, size, rem);
      assign(spanProps, own);
      resolveGradientColor(spanProps);
      const children = change(child.children, spanProps.textTransform);
      return [{ ...child, children, props: spanProps }];
    });
  };

  const visit = (
    node: SoneNode,
    defaults: ResolvedTextProps,
  ): CompiledNode[] => {
    if (node == null) return [];
    if (node.type === "text-default") {
      const inherited = { ...defaults };
      const own: Record<string, unknown> = { ...node.props };
      const size = sizeOf(node.props.size, defaults.size);
      if (own.size != null) own.size = size;
      resolveUnits(own, size, rem);
      assignPresent(inherited, own);
      return node.children.flatMap((child) => visit(child, inherited));
    }

    if (node.type === "photo") {
      const compiled = photo(node, defaults.size);
      return compiled == null ? [] : [compiled];
    }

    const props: CompiledNode["props"] = { ...node.props };
    const compiled: CompiledNode = {
      id: nextId++,
      type: node.type,
      props,
      children: [],
    };
    let em = defaults.size;
    if (node.type === "text") {
      em = sizeOf(node.props.size, em);
      if (props.size != null) props.size = em;
    }
    decorate(props, em);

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
    if (node.type === "table" && Array.isArray(props.cellSpacing)) {
      applyCellSpacing(compiled, props.cellSpacing);
    }
    return [compiled];
  };

  /** Props any kind of node can have. */
  const decorate = (props: CompiledNode["props"], em: number) => {
    resolveUnits(props, em, rem);
    if (Array.isArray(props.background)) {
      props.background = backgrounds(props.background, em);
    }
    if (Array.isArray(props.mask)) props.mask = backgrounds(props.mask, em);
    if (Array.isArray(props.filters)) warnAboutFilters(props.filters);
    if (typeof props.backdropFilter === "string") {
      warnAboutFilters([props.backdropFilter]);
    }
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

    for (const child of node.children) {
      if (typeof child === "string") continue;
      const own = child.type === "span" ? child.props.font : findFonts(child);
      for (const font of own ?? []) fonts.add(font);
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
