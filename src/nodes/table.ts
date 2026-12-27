/**
 * Tables.
 */
import type { LengthPercentage } from "../css/units.ts";
import type { SoneNode } from "./index.ts";
import {
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";
import { RENAMED_IN_TABLES } from "./renamed.ts";
import type { TextDefaultNode } from "./text.ts";

// FIXME: Table doesn't support children layout similar to Text component
export interface TableProps extends LayoutProps {
  /** padding of cells that have none: across, and down if it is another */
  cellSpacing?: LengthPercentage[];
}

export interface TablePropsBuilder<T>
  extends LayoutPropsBuilder<T, TableProps> {
  /**
   * Padding for the cells that do not have their own.
   * @example cellSpacing(8) // on every side
   * @example cellSpacing(12, 6) // left and right, then top and bottom
   */
  cellSpacing(...values: NonUndefined<TableProps["cellSpacing"]>): T;
}

export interface TableNode extends TablePropsBuilder<TableNode> {
  id: number;
  type: "table";
  children: Array<TableRowNode | undefined | null>;
}

export interface TableRowProps extends LayoutProps {}

export interface TableRowPropsBuilder<T>
  extends LayoutPropsBuilder<T, TableRowProps> {}

export interface TableRowNode extends TableRowPropsBuilder<TableRowNode> {
  id: number;
  type: "table-row";
  children: Array<TextDefaultNode | TableCellNode | null | undefined>;
}

/**
 * Creates a table. Columns are as wide as their widest cell, unless cells have a
 * width.
 * @param children - rows
 * @example
 * Table(
 *   TableRow(TableCell(Text("Item")), TableCell(Text("Price"))),
 *   TableRow(TableCell(Text("Tea")), TableCell(Text("$2"))),
 * ).cellSpacing(12, 6).borderWidth(1).borderColor("silver")
 */
export function Table(...children: TableRowNode[]): TableNode {
  const props: TableProps = {};
  return {
    id: -1,
    type: "table",
    children,
    ...layoutPropsBuilder(props),
    ...RENAMED_IN_TABLES,
    cellSpacing(...values) {
      props.cellSpacing = values;
      return this;
    },
  };
}

/**
 * Creates a row of a table. Pages break between rows, not through them.
 * @param children - cells, or a `TextDefault` with cells
 * @example TableRow(TableCell(Text("Tea")), TableCell(Text("$2"))).bg("ivory")
 */
export function TableRow(
  ...children: Array<TextDefaultNode | TableCellNode | null | undefined>
): TableRowNode {
  const props: TableRowProps = {};

  return {
    id: -1,
    type: "table-row",
    children,
    ...layoutPropsBuilder(props),
  };
}

export interface TableCellProps extends LayoutProps {
  colspan?: number;
  rowspan?: number;
  /** What it is a header of, if it is one. */
  header?: "column" | "row" | "both";
}

export interface TableCellPropsBuilder<T>
  extends LayoutPropsBuilder<T, TableCellProps> {
  /** How many columns the cell covers */
  colspan: (value: NonUndefined<TableCellProps["colspan"]>) => T;
  /** How many rows the cell covers */
  rowspan: (value: NonUndefined<TableCellProps["rowspan"]>) => T;
  /**
   * Say in tagged PDFs that it is the header of its column, unless told
   * otherwise. It does not change how the cell looks.
   */
  header: (of?: NonUndefined<TableCellProps["header"]>) => T;
}

export interface TableCellNode extends TableCellPropsBuilder<TableCellNode> {
  id: number;
  type: "table-cell";
  children: SoneNode[];
}

/**
 * Creates a cell of a table.
 * @param children - content nodes
 * @example TableCell(Text("Total").weight("bold")).colspan(2).padding(8)
 */
export function TableCell(...children: SoneNode[]): TableCellNode {
  const props: TableCellProps = {};

  return {
    id: -1,
    type: "table-cell",
    children,
    ...layoutPropsBuilder(props),
    colspan(value) {
      props.colspan = value;
      return this;
    },
    rowspan(value) {
      props.rowspan = value;
      return this;
    },
    header(of = "column") {
      props.header = of;
      return this;
    },
    props,
  };
}
