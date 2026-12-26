/**
 * Handing a compiled tree to the engine as JSON, read by `native/src/doc.rs`.
 */

import type { SoneImage } from "../canvas/image.ts";
import type { NativeImage } from "../engine/types.ts";
import type { SpanNode, SpanProps } from "../nodes/index.ts";
import type { CompiledNode } from "./compile.ts";

export interface SerializedDocument {
  json: string;
  /** What photos refer to by index. */
  images: NativeImage[];
  /** What text segments refer to by index. */
  styles: SpanProps[];
}

/** Props that are written separately or that the engine has no use for. */
const ELSEWHERE = {
  src: undefined,
  image: undefined,
  background: undefined,
  clipImage: undefined,
  listStyle: undefined,
};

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
  // Many spans are styled alike, as in highlighted code.
  const styleIndexes = new Map<string, number>();

  const style = (props: SpanProps): number => {
    const key = JSON.stringify(props);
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
      return `[${style(item.props)},${JSON.stringify(item.children)}]`;
    }
    return node(item as CompiledNode);
  };

  const node = ({ id, type, props, children }: CompiledNode): string => {
    const { image, background, clipImage } = props;
    let json = JSON.stringify({ ...props, ...ELSEWHERE });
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
  return { json: replaceLoneSurrogates(json), images, styles };
}
