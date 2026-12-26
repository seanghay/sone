/**
 * Lists.
 */
import type { Length, LengthPercentage } from "../css/units.ts";
import type { SoneNode } from "./index.ts";
import {
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";
import type { SpanNode } from "./text.ts";

/**
 * List marker and container customization properties
 */
export interface ListProps extends LayoutProps {
  /** Bullet/numbering style: "disc" (•), "circle" (◦), "square" (▪), "dash" (–), "decimal", "none", custom string, a SpanNode for full styling, or an arrow function `(index: number) => SpanNode` for dynamic per-item markers (index is 0-based) */
  listStyle?:
    | "disc"
    | "circle"
    | "square"
    | "decimal"
    | "dash"
    | "none"
    | (string & {})
    | SpanNode
    | ((index: number) => SpanNode);
  /** Gap between marker and item content (default: 8) */
  markerGap?: LengthPercentage;
  /** Top and bottom padding applied to each marker (default: 0) */
  markerOffset?: Length;
  /** Starting number for decimal lists — named startIndex because "start" is taken by LayoutProps (CSS inset-inline-start) */
  startIndex?: number;
}

export interface ListPropsBuilder<T> extends LayoutPropsBuilder<T, ListProps> {
  listStyle(value: NonUndefined<ListProps["listStyle"]>): T;
  markerGap(value: NonUndefined<ListProps["markerGap"]>): T;
  markerOffset(value: NonUndefined<ListProps["markerOffset"]>): T;
  startIndex(value: NonUndefined<ListProps["startIndex"]>): T;
}

/**
 * Vertical list container — like HTML ul/ol
 */
export interface ListNode extends ListPropsBuilder<ListNode> {
  id: number;
  type: "list";
  children: Array<ListItemNode | null | undefined>;
}

/**
 * List item with auto-generated marker — like HTML li
 */
export interface ListItemNode extends LayoutPropsBuilder<ListItemNode> {
  id: number;
  type: "list-item";
  children: SoneNode[];
}

function listPropsBuilder<T>(props: ListProps = {}): ListPropsBuilder<T> {
  return {
    ...layoutPropsBuilder<T>(props),
    props,
    listStyle(value) {
      props.listStyle = value;
      return this as unknown as T;
    },
    markerGap(value) {
      props.markerGap = value;
      return this as unknown as T;
    },
    markerOffset(value) {
      props.markerOffset = value;
      return this as unknown as T;
    },
    startIndex(value) {
      props.startIndex = value;
      return this as unknown as T;
    },
  };
}

/**
 * Creates a vertical list container — like HTML ul/ol
 * @param children - ListItem nodes
 * @example
 * List(
 *   ListItem(Text("First")),
 *   ListItem(Text("Second")),
 * ).listStyle("disc").markerGap(10).gap(6)
 */
export function List(
  ...children: Array<ListItemNode | null | undefined>
): ListNode {
  const props: ListProps = {};
  return {
    id: -1,
    type: "list",
    children,
    ...listPropsBuilder<ListNode>(props),
    props,
  };
}

/**
 * Creates a list item with auto-generated marker — like HTML li
 * @param children - content nodes
 * @example
 * ListItem(Text("Hello world"))
 */
export function ListItem(...children: SoneNode[]): ListItemNode {
  return {
    id: -1,
    type: "list-item",
    children,
    ...layoutPropsBuilder<ListItemNode>(),
  };
}
