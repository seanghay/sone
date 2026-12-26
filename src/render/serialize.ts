/**
 * Handing a compiled tree to the engine as JSON, read by `engine/doc.rs`.
 */

import type { SoneImage } from "../canvas/image.ts";
import type { NativeImage } from "../engine/types.ts";
import type { SpanNode, SpanProps } from "../nodes/index.ts";
import { type CompiledNode, DEFAULT_TEXT_PROPS } from "./compile.ts";

export interface SerializedDocument {
  json: string;
  /** What photos refer to by index. */
  images: NativeImage[];
  /** What text segments refer to by index. */
  styles: SpanProps[];
  /** The index of each span's style. */
  spans: Map<SpanNode, number>;
}

/** Props that are written separately or that the engine has no use for. */
const ELSEWHERE = new Set([
  "src",
  "image",
  "background",
  "clipImage",
  "listStyle",
]);

/** Text defaults that the engine shares, so they need not be sent. */
const {
  size: _size,
  font: _font,
  align: _align,
  strokeColor: _strokeColor,
  ...SHARED
}: Record<string, unknown> = DEFAULT_TEXT_PROPS;

/** The props that tell the engine something. */
function relevant(
  props: Record<string, unknown>,
  isText: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key in props) {
    const value = props[key];
    if (value == null || Number.isNaN(value) || ELSEWHERE.has(key)) continue;
    if (isText && value === SHARED[key]) continue;
    out[key] = value;
  }
  return out;
}

/** JSON may hold unpaired surrogates, which are not valid in UTF-8. */
function replaceLoneSurrogates(json: string): string {
  if (!json.includes("\\ud")) return json;
  return json.replace(/\\\\|\\ud[89a-f][0-9a-f]{2}/g, (match) =>
    match === "\\\\" ? match : "\\ufffd",
  );
}

export function serialize(root: CompiledNode): SerializedDocument {
  const images: NativeImage[] = [];
  const styles: SpanProps[] = [];
  const spans = new Map<SpanNode, number>();
  // Many spans are styled alike, as in highlighted code.
  const styleIndexes = new Map<string, number>();

  const style = (props: SpanProps): number => {
    const key = JSON.stringify(
      relevant(props as Record<string, unknown>, true),
    );
    let index = styleIndexes.get(key);
    if (index == null) {
      index = styles.push(props) - 1;
      styleIndexes.set(key, index);
    }
    return index;
  };

  const child = (item: CompiledNode | SpanNode | string): string => {
    if (typeof item === "string") return JSON.stringify(item);
    if (item.type === "span") {
      const index = style(item.props);
      spans.set(item, index);
      return `[${index},${JSON.stringify(item.children)}]`;
    }
    return node(item as CompiledNode);
  };

  const node = ({ id, type, props, children }: CompiledNode): string => {
    const { image, background, clipImage } = props;
    let json = JSON.stringify(relevant(props, type === "text"));
    const add = (key: string, value: string) => {
      const separator = json === "{}" ? "" : ",";
      json = `${json.slice(0, -1)}${separator}"${key}":${value}}`;
    };
    if (image != null) {
      add("image", `${images.push((image as SoneImage).image) - 1}`);
    }
    if (clipImage != null) add("clipImage", node(clipImage));
    if (Array.isArray(background)) {
      const list = background.map((item) =>
        item.type === "photo" ? node(item) : JSON.stringify(item),
      );
      add("background", `[${list}]`);
    }
    return `{"id":${id},"type":"${type}","props":${json},"children":[${children.map(child)}]}`;
  };

  const tree = node(root);
  const json = `{"styles":[${[...styleIndexes.keys()]}],"root":${tree}}`;
  return { json: replaceLoneSurrogates(json), images, styles, spans };
}
