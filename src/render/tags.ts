/**
 * What the parts of a document are, for tagged PDFs. Assistive technology reads
 * these instead of guessing from where things are on the page.
 */
import type { CompiledNode } from "./compile.ts";

/** Read by `element` in `paint/pdf.rs`. */
export interface Tag {
  /** A structure type of PDF. */
  type: string;
  /** What the engine marks the content with. */
  id?: number;
  alt?: string;
  colspan?: number;
  rowspan?: number;
  scope?: "Column" | "Row" | "Both";
  children?: Tag[];
}

/** The parts of a text node that are links or, among those, plain text. */
export interface TextPart {
  id: number;
  link: boolean;
}

/** Keep in step with `paint/pdf.rs`. */
const LINK = 1 << 24;
/** Where the ids of parts of text start. */
export const PARTS = 1 << 25;

const SCOPES = { column: "Column", row: "Row", both: "Both" } as const;

/** Zero stands for nothing. */
const idOf = (node: CompiledNode) => node.id + 1;

/**
 * The tags of a document.
 * @param parts - for text nodes with links, what each child is part of
 */
export function tagsOf(
  root: CompiledNode,
  parts: Map<CompiledNode, Array<TextPart | undefined>>,
): Tag {
  let photos = 0;

  const visitAll = (nodes: CompiledNode["children"], inText = false) =>
    nodes.flatMap((child) =>
      typeof child === "string" || child.type === "span"
        ? []
        : visit(child as CompiledNode, inText),
    );

  /** Put tags in a link if their node is one. */
  const linked = (node: CompiledNode, children: Tag[]): Tag[] =>
    node.props.link == null
      ? children
      : [{ type: "Link", id: LINK + idOf(node), children }];

  const text = (node: CompiledNode, inText: boolean): Tag => {
    const { heading, link } = node.props;
    const own = parts.get(node);
    const children = node.children.flatMap((child, index): Tag[] => {
      if (typeof child !== "string" && child.type !== "span") {
        return visit(child as CompiledNode, true);
      }
      const part = own?.[index];
      if (part == null || part === own?.[index - 1]) return [];
      return [{ type: part.link ? "Link" : "Span", id: part.id }];
    });
    const type = heading != null ? `H${heading}` : inText ? "Span" : "P";
    if (link == null) return { type, id: idOf(node), children };
    const content = { type: "Span", id: idOf(node), children };
    return { type, children: linked(node, [content]) };
  };

  const row = (node: CompiledNode): Tag => {
    const cells = node.children as CompiledNode[];
    const children = cells.flatMap((cell): Tag[] => {
      if (cell.type !== "table-cell") return visit(cell, false);
      const { header, colspan, rowspan, alt } = cell.props;
      const inside =
        alt === ""
          ? []
          : alt != null
            ? [{ type: "Figure", id: LINK * 3 + idOf(cell), alt }]
            : visitAll(cell.children);
      return [
        {
          type: header == null ? "TD" : "TH",
          id: idOf(cell),
          ...(colspan > 1 && { colspan }),
          ...(rowspan > 1 && { rowspan }),
          ...(header != null && {
            scope: SCOPES[header as keyof typeof SCOPES],
          }),
          children: linked(cell, inside),
        },
      ];
    });
    // Only cells can be in a row, so its link goes into the first one.
    if (node.props.link != null && children[0] != null) {
      children[0].children = [
        ...linked(node, []),
        ...(children[0].children ?? []),
      ];
    }
    return { type: "TR", children };
  };

  const item = (node: CompiledNode): Tag[] => {
    const [marker, content] = node.children as CompiledNode[];
    if (node.props.alt === "") return [];
    return [
      {
        type: "LI",
        children: [
          { type: "Lbl", id: idOf(marker) },
          {
            type: "LBody",
            children: linked(
              node,
              node.props.alt == null
                ? visitAll(content.children)
                : [{ type: "Figure", id: idOf(node), alt: node.props.alt }],
            ),
          },
        ],
      },
    ];
  };

  const visit = (node: CompiledNode, inText: boolean): Tag[] => {
    const { alt } = node.props;
    if (alt === "") return linked(node, []).filter((tag) => tag.id != null);
    if (alt != null || node.type === "photo") {
      if (alt == null) photos++;
      return linked(node, [
        { type: "Figure", id: idOf(node), ...(alt != null && { alt }) },
      ]);
    }
    switch (node.type) {
      case "text":
        return [text(node, inText)];
      case "table":
        return linked(node, [
          {
            type: "Table",
            children: (node.children as CompiledNode[]).map(row),
          },
        ]);
      case "list":
        return linked(node, [
          {
            type: "L",
            children: (node.children as CompiledNode[]).flatMap(item),
          },
        ]);
      default:
        return linked(node, visitAll(node.children, inText));
    }
  };

  const document = { type: "Document", children: visit(root, false) };
  if (photos > 0) {
    console.warn(
      `[sone] ${photos === 1 ? "A photo has" : `${photos} photos have`} no .alt() text for people who cannot see ${photos === 1 ? "it" : "them"}. Use .alt("") if it is only decoration.`,
    );
  }
  return document;
}

/** Whether there is anything to make a bookmark of. */
export function hasHeadings({ type, children }: Tag): boolean {
  return /^H[1-6]$/.test(type) || (children?.some(hasHeadings) ?? false);
}
