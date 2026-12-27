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
import { collapse } from "./spaces.ts";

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
  wordBreak: "normal",
  lineBreak: "auto",
  overflowWrap: "break-word",
  hyphens: "manual",
  whiteSpaceCollapse: "preserve",
  alignLast: "auto",
  textJustify: "inter-word",
  textOverflow: "clip",
  lineHeight: Number.NaN,
  paragraphSpacing: 0,
  indentSize: 0,
  hangingIndentSize: 0,
  align: "start",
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
  tabSize: 8,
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
  "baseline",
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

/** Lengths along a path, which `scalePath` changes together with its shape. */
const ALONG_PATHS = new Set([
  "roundCorners",
  "strokeDashArray",
  "strokeDashOffset",
  "strokeWidth",
]);

/** Numbers without a unit in the two values of a position. */
const PLAIN = /(^|\s)([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?=\s|$)/gi;

/** A multiple of the font size, or a length in pixels as CSS. */
function lineHeightOf(value: string, em: number, rem: number): number | string {
  const text = value.trim();
  if (text.toLowerCase() === "normal") return Number.NaN;
  // These are multiples too, so they follow the size that autofit chooses.
  const [, multiple, unit] = text.match(/^(\+?[\d.]+)(em|%)?$/i) ?? [];
  const times = Number(multiple) / (unit === "%" ? 100 : 1);
  if (Number.isFinite(times)) return times;
  const pixels = lengthOf(toPixels(text, em, rem), em);
  if (pixels >= 0) return `${pixels}px`;
  throw new Error(`Invalid lineHeight ${JSON.stringify(value)}.`);
}

/**
 * Turn `em`, `rem` and plain numbers into pixels. `em` is the size of the node's
 * own text, and `scale` how many pixels a number stands for.
 */
function resolveUnits(
  props: Record<string, unknown>,
  em: number,
  rem: number,
  scale: number,
  isPath = false,
): void {
  const resolve = (value: unknown) => {
    if (typeof value === "string") return toPixels(value, em, rem);
    return typeof value === "number" ? value * scale : value;
  };
  for (const [key, value] of Object.entries(props)) {
    if (key === "lineHeight" && typeof value === "string") {
      props[key] = lineHeightOf(value, em, rem);
      continue;
    }
    if (key === "tabSize" && typeof value === "string") {
      const pixels = lengthOf(toPixels(value, em, rem), em);
      if (!(pixels >= 0)) {
        throw new Error(`Invalid tabSize ${JSON.stringify(value)}.`);
      }
      props[key] = `${pixels}px`;
      continue;
    }
    if (!WITH_LENGTHS.has(key)) continue;
    const isPlain = scale === 1 || (isPath && ALONG_PATHS.has(key));
    if (Array.isArray(value)) {
      const changes = (item: unknown) =>
        typeof item === "string" || (typeof item === "number" && !isPlain);
      if (value.some(changes)) {
        props[key] = value.map((item) =>
          changes(item) ? resolve(item) : item,
        );
      }
    } else if (typeof value === "string") {
      // Tracking follows the size that autofit chooses.
      if (key === "letterSpacing" && /^[-+\d.]+em$/.test(value.trim()))
        continue;
      props[key] = resolve(value);
      if (key === "objectPosition" || key === "transformOrigin") {
        props[key] = (props[key] as string).replace(
          PLAIN,
          (_, before, number) => `${before}${Number(number) * scale}px`,
        );
      }
    } else if (typeof value === "number" && !isPlain) {
      props[key] = value * scale;
    }
  }
  if (scale === 1) return;
  if (isPath) props.scalePath = ((props.scalePath as number) ?? 1) * scale;
  // The coordinates of an SVG path are plain numbers too.
  if (props.clipPath != null) props.clipScale = scale;
  if (Array.isArray(props.filters)) {
    props.filters = props.filters.map((filter) =>
      String(filter).replace(
        /\bblur\(\s*([\d.]+)\s*\)/gi,
        (_, radius) => `blur(${Number(radius) * scale}px)`,
      ),
    );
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
type Inheritable = Omit<SpanProps, "direction" | "textWrap">;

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
  props.width = absolute(props.width);
  props.height = absolute(props.height);
  const isSet = (side: unknown) => side != null && side !== "auto";
  if (!isSet(props.width) && !isSet(props.height)) {
    props.width = image.width;
    if (props.aspectRatio == null) props.height = image.height;
  } else if (!isSet(props.width) || !isSet(props.height)) {
    // The engine finds the other one, as this one may depend on the parent.
    props.aspectRatio ??= image.width / image.height;
  }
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
function withMarkers(node: ListNode, scale: number): ListNode["children"] {
  const {
    listStyle,
    startIndex = 1,
    markerGap = 8 / scale,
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
 * @param scale - how many pixels a plain number stands for
 */
export async function compile(
  root: SoneNode,
  loadImage: (src: string | Uint8Array) => Promise<SoneImage>,
  scale = 1,
): Promise<CompiledNode | undefined> {
  let nextId = 0;
  const loading: Promise<void>[] = [];

  const sizeOf = (
    size: LengthPercentage | undefined,
    inherited: number,
  ): number => {
    if (size == null) return inherited;
    if (typeof size === "number") return size * scale;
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
        resolveUnits(place, em, rem, scale);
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
    const texts = collapse(
      node.children.map((child) => {
        if (typeof child === "string") return child;
        if (child.type === "span") return child.children;
        // A box is not a space, unless the text flows around it.
        return "float" in child.props ? "" : null;
      }),
      props.whiteSpaceCollapse,
    );

    return node.children.flatMap((child, index): CompiledNode["children"] => {
      const text = texts[index] ?? "";
      if (typeof child === "string") return [change(text, props.textTransform)];
      if (child.type !== "span") {
        // A box ends a word.
        if (changesCase) change = caseChanger();
        const inherited = { ...defaults, ...inherit(INHERITED_BY_BOXES) };
        return visit(child, inherited as ResolvedTextProps);
      }
      const spanProps = inherit(INHERITED);
      const size = sizeOf(child.props.size, props.size);
      const own: SpanProps = { ...child.props };
      resolveUnits(own as Record<string, unknown>, size, rem, scale);
      if (own.size != null) own.size = size;
      assign(spanProps, own);
      resolveGradientColor(spanProps);
      const children = change(text, spanProps.textTransform);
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
      resolveUnits(own, size, rem, scale);
      if (own.size != null) own.size = size;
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
    const isText = node.type === "text";
    const em = isText ? sizeOf(node.props.size, defaults.size) : defaults.size;
    decorate(props, em, node.type === "path");
    if (isText && props.size != null) props.size = em;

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
      node.type === "list" ? withMarkers(node, scale) : node.children;
    compiled.children = children.flatMap((child) => visit(child, defaults));
    if (node.type === "table" && Array.isArray(props.cellSpacing)) {
      applyCellSpacing(compiled, props.cellSpacing);
    }
    return [compiled];
  };

  /** Props any kind of node can have. */
  const decorate = (
    props: CompiledNode["props"],
    em: number,
    isPath = false,
  ) => {
    resolveUnits(props, em, rem, scale, isPath);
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

/** The names of all fonts that the text in a compiled tree asks for. */
export function findFonts(
  node: CompiledNode,
  found = new Set<FontValue>(),
): Set<FontValue> {
  const add = (fonts: FontValue[] = []) => {
    for (const font of fonts) found.add(font);
  };
  if (node.type === "text") add(node.props.font);
  for (const child of node.children) {
    if (typeof child === "string") continue;
    if (child.type === "span") add(child.props.font);
    else findFonts(child as CompiledNode, found);
  }
  return found;
}
