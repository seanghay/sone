/**
 * Containers: rows, columns, grids and clip groups.
 */
import type { LengthPercentage } from "../css/units.ts";
import type { SoneNode } from "./index.ts";
import {
  type AlignItems,
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";

/**
 * The size of a column or a row of a grid, as in CSS.
 * @example 120, "1fr", "25%", "auto", "minmax(100px, 1fr)"
 */
export type GridTrackSize =
  | LengthPercentage
  | "auto"
  | "min-content"
  | "max-content"
  | `${number}fr`
  | `minmax(${string})`
  | `fit-content(${string})`;

/**
 * One or several tracks.
 * @example "1fr", "100px auto 20%", "repeat(auto-fill, minmax(120px, 1fr))"
 */
export type GridTrack =
  | GridTrackSize
  | `repeat(${string})`
  | `${string} ${string}`;

/** Which way children without a place fill a grid. */
export type GridAutoFlow =
  | "row"
  | "column"
  | "dense"
  | "row dense"
  | "column dense";

/**
 * Horizontal layout container (flexDirection: row)
 */
export interface RowNode extends LayoutPropsBuilder<RowNode> {
  id: number;
  type: "row";
  children: SoneNode[];
}

export interface ColumnProps extends LayoutProps {
  columnCount?: number;
  columnFill?: "balance" | "auto";
}

export interface ColumnPropsBuilder<T>
  extends LayoutPropsBuilder<T, ColumnProps> {
  /**
   * Divide the content over columns of equal width, as in a newspaper. Text and
   * boxes can go on in the next column, and on the next page.
   *
   * `.columnGap()` is the space between columns, and `.rowGap()` that between
   * the children in one. `.pageBreak("before")` and `"after"` start a new column
   * here, and `"avoid"` keeps a child in one column.
   * @example Column(Text(article)).columnCount(2).columnGap(24)
   */
  columnCount(value: number): T;
  /**
   * `"balance"`, the default, makes the columns about as high as each other.
   * `"auto"` fills one after the other, which takes a height or pages to do.
   */
  columnFill(value: NonUndefined<ColumnProps["columnFill"]>): T;
}

/**
 * Vertical layout container (flexDirection: column)
 */
export interface ColumnNode extends ColumnPropsBuilder<ColumnNode> {
  id: number;
  type: "column";
  children: SoneNode[];
}

export interface GridProps extends LayoutProps {
  columns?: GridTrack[];
  rows?: GridTrack[];
  autoRows?: GridTrack[];
  autoColumns?: GridTrack[];
  areas?: string[];
  autoFlow?: GridAutoFlow;
  justifyItems?: AlignItems;
}

export interface GridPropsBuilder<T> extends LayoutPropsBuilder<T, GridProps> {
  /**
   * The width of each column. `"1fr"` is a share of what is left, `"auto"` is
   * as wide as its content, or shares what is left with
   * `.justifyContent("stretch")`.
   * @example columns(120, "1fr"), columns("120px 1fr"), columns("repeat(3, 1fr)")
   */
  columns(...values: GridTrack[]): T;
  /** The height of each row, as in `.columns()`. */
  rows(...values: GridTrack[]): T;
  /** The height of rows that `.rows()` does not list. */
  autoRows(...values: GridTrack[]): T;
  /** The width of columns that `.columns()` does not list. */
  autoColumns(...values: GridTrack[]): T;
  /**
   * Name the cells, a string for each row, for `.gridArea()`. `.` has no name.
   * @example areas("head head", "side main")
   */
  areas(...rows: string[]): T;
  /**
   * Fill rows or columns first. `dense` also goes back to fill gaps, so that
   * children can be out of order.
   */
  autoFlow(value: GridAutoFlow): T;
  /** Align the children across their cells. They fill them by default. */
  justifyItems(value: NonUndefined<GridProps["justifyItems"]>): T;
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
  const props: ColumnProps = {};
  return {
    id: -1,
    type: "column",
    children,
    ...layoutPropsBuilder(props),
    columnCount(value) {
      if (!Number.isInteger(value) || value < 1 || value > 1000) {
        throw new Error(
          `.columnCount() takes a whole number from 1 to 1000, not ${value}.`,
        );
      }
      props.columnCount = value;
      return this;
    },
    columnFill(value) {
      props.columnFill = value;
      return this;
    },
  };
}

/**
 * Inserts an explicit page break at this position in the layout.
 * Only takes effect with `page` or `pageHeight` in the config, and in columns.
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
 * Creates a CSS grid. Children go into the next free cell, unless they have a
 * place of their own from `.gridColumn()`, `.gridRow()` or `.gridArea()`.
 * @param children - child nodes placed into the grid
 * @example Grid(Text("A"), Text("B")).columns("1fr", "1fr").columnGap(10)
 * @example Grid(...cards).columns("repeat(auto-fill, minmax(120px, 1fr))")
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
    areas(...rows) {
      props.areas = rows;
      return this;
    },
    autoFlow(value) {
      props.autoFlow = value;
      return this;
    },
    justifyItems(value) {
      props.justifyItems = value;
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
