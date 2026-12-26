/** Just enough of a PDF reader to look at what Sone wrote. */
import { inflateSync } from "node:zlib";

export interface PdfObject {
  id: number;
  /** The dictionary, as it is in the file. */
  source: string;
  /** Unpacked, for streams of text. */
  stream?: string;
}

export function readPdf(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString("latin1");
  const objects: PdfObject[] = [];
  for (const match of text.matchAll(/(\d+) 0 obj\n([\s\S]*?)\nendobj/g)) {
    const [, id, body] = match;
    const [source, data] = body.split(/ ?stream\n/, 2) as [string, string?];
    const packed = data != null && source.includes("/FlateDecode");
    const stream = packed
      ? inflateSync(Buffer.from(data, "latin1")).toString("latin1")
      : data;
    objects.push({ id: Number(id), source, stream });
  }
  const find = (pattern: RegExp) =>
    objects.filter((object) => pattern.test(object.source));
  return { text, objects, find };
}

/** `(text)` or `<FEFF…>` as a string. */
export function pdfString(value: string): string {
  if (!value.startsWith("<")) {
    return value.slice(1, -1).replace(/\\(.)/g, "$1");
  }
  const bytes = Buffer.from(value.slice(1, -1).trim(), "hex");
  return bytes[0] === 0xfe
    ? new TextDecoder("utf-16be").decode(bytes.subarray(2))
    : bytes.toString("latin1");
}

/** The value of a key in a dictionary. */
export function field(source: string, key: string): string | undefined {
  const match = source.match(
    new RegExp(
      `/${key}\\s*(\\((?:\\\\.|[^\\\\)])*\\)|<[0-9A-Fa-f ]*>|/[^/\\s<>[\\]()]+|\\[[^\\]]*\\]|[-\\d. ]+R?)`,
    ),
  );
  return match?.[1].trim();
}

/** The tags, as nested lists: `["P", "Link"]` is a link in a paragraph. */
export type TagTree = [string, ...TagTree[]];

export function tagTree(bytes: Uint8Array): TagTree {
  const { objects, find } = readPdf(bytes);
  const [root] = find(/\/Type\s*\/StructTreeRoot/);
  const byId = new Map(objects.map((object) => [object.id, object]));
  const visit = (id: number): TagTree => {
    const { source } = byId.get(id) as PdfObject;
    // Kids are references. What else is in the list are pieces of content.
    const kids = source.match(/\/K\s*(\[[\s\S]*\]|\d+ 0 R|\d+)/)?.[1] ?? "";
    const plain = kids.replace(/<<[\s\S]*?>>/g, "").replace(/\][\s\S]*/, "");
    const children = [...plain.matchAll(/(\d+) 0 R/g)].map((m) => Number(m[1]));
    return [
      field(source, "S")?.slice(1) ?? "?",
      ...children
        .filter((child) => byId.get(child)?.source.includes("/StructElem"))
        .map(visit),
    ];
  };
  return visit(Number(root.source.match(/\/K\s*(\d+) 0 R/)?.[1]));
}
