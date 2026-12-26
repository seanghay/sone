/**
 * Containers: rows, columns, grids and clip groups.
 */
import type { SoneNode } from "./index.ts";
import {
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
} from "./layout.ts";

export type GridTrack = number | "auto" | `${number}fr`;

/**
 * Horizontal layout container (flexDirection: row)
 */
export interface RowNode extends LayoutPropsBuilder<RowNode> {
  id: number;
  type: "row";
  children: SoneNode[];
}

/**
 * Vertical layout container (flexDirection: column)
 */
export interface ColumnNode extends LayoutPropsBuilder<ColumnNode> {
  id: number;
  type: "column";
  children: SoneNode[];
}

export interface GridProps extends LayoutProps {
  columns?: GridTrack[];
  rows?: GridTrack[];
  autoRows?: GridTrack[];
  autoColumns?: GridTrack[];
}

export interface GridPropsBuilder<T> extends LayoutPropsBuilder<T, GridProps> {
  columns(...values: GridTrack[]): T;
  rows(...values: GridTrack[]): T;
  autoRows(...values: GridTrack[]): T;
  autoColumns(...values: GridTrack[]): T;
}

export interface GridNode extends GridPropsBuilder<GridNode> {
  id: number;
  type: "grid";
  children: SoneNode[];
}

/**
 * Creates a vertical layout container
 * @param children - child nodes to layout vertically
 * @example Column(Text("Top"), Text("Bottom")).gap(10)
 */
export function Column(...children: SoneNode[]): ColumnNode {
  return {
    id: -1,
    type: "column",
    children,
    ...layoutPropsBuilder(),
  };
}

/**
 * Inserts an explicit page break at this position in the layout.
 * Only takes effect when rendering with a pageHeight config.
 * @example
 *   Column(
 *     Text("Page 1 content"),
 *     PageBreak(),
 *     Text("Page 2 content"),
 *   )
 */
export function PageBreak(): ColumnNode {
  return Column().height(0).pageBreak("before");
}

/**
 * Creates a horizontal layout container
 * @param children - child nodes to layout horizontally
 * @example Row(Text("Left"), Text("Right")).gap(10)
 */
export function Row(...children: SoneNode[]): RowNode {
  return {
    id: -1,
    type: "row",
    children,
    ...layoutPropsBuilder(),
  };
}

/**
 * Creates a grid layout container with row-major auto placement.
 * @param children - child nodes placed into the grid
 * @example Grid(Text("A"), Text("B")).columns("1fr", "1fr").columnGap(10)
 */
export function Grid(...children: SoneNode[]): GridNode {
  const props: GridProps = {};
  return {
    id: -1,
    type: "grid",
    children,
    ...layoutPropsBuilder(props),
    columns(...values) {
      props.columns = values;
      return this;
    },
    rows(...values) {
      props.rows = values;
      return this;
    },
    autoRows(...values) {
      props.autoRows = values;
      return this;
    },
    autoColumns(...values) {
      props.autoColumns = values;
      return this;
    },
  };
}

/**
 * Layout props for a clip-group container
 */
export interface ClipGroupProps extends LayoutProps {
  /** SVG path data that defines the clip region for all children */
  clipPath?: string;
}

/**
 * A layout container that clips all its children to an arbitrary SVG path shape.
 */
export interface ClipGroupNode
  extends LayoutPropsBuilder<ClipGroupNode, ClipGroupProps> {
  id: number;
  type: "clip-group";
  children: SoneNode[];
  /** Update the clip path after construction */
  clipPath(value: string): ClipGroupNode;
}

/**
 * Creates a layout container that clips all children to an SVG path shape.
 * Useful for shape-masked composites: photo collages, custom avatar frames, etc.
 * @param path - SVG path string defining the clip region (coordinates relative to the node's top-left corner)
 * @param children - content nodes rendered inside the clip
 * @example
 * ClipGroup("M 75 0 L 150 150 L 0 150 Z",
 *   Photo(img).size(150, 150),
 * ).size(150, 150)
 */
export function ClipGroup(
  path: string,
  ...children: SoneNode[]
): ClipGroupNode {
  const props: ClipGroupProps = { clipPath: path };
  return {
    id: -1,
    type: "clip-group",
    children,
    ...layoutPropsBuilder<ClipGroupNode>(props),
    props,
    clipPath(value: string) {
      props.clipPath = value;
      return this;
    },
  };
}
