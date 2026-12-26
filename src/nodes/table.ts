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
import type { TextDefaultNode } from "./text.ts";

// FIXME: Table doesn't support children layout similar to Text component
export interface TableProps extends LayoutProps {
  spacing?: LengthPercentage[];
}

export interface TablePropsBuilder<T>
  extends LayoutPropsBuilder<T, TableProps> {
  spacing(...values: NonUndefined<TableProps["spacing"]>): T;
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

export function Table(...children: TableRowNode[]): TableNode {
  const props: TableProps = {};
  return {
    id: -1,
    type: "table",
    children,
    ...layoutPropsBuilder(props),
    spacing(...values) {
      props.spacing = values;
      return this;
    },
  };
}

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
}

export interface TableCellPropsBuilder<T>
  extends LayoutPropsBuilder<T, TableCellProps> {
  colspan: (value: NonUndefined<TableCellProps["colspan"]>) => T;
  rowspan: (value: NonUndefined<TableCellProps["rowspan"]>) => T;
}

export interface TableCellNode extends TableCellPropsBuilder<TableCellNode> {
  id: number;
  type: "table-cell";
  children: SoneNode[];
}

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
    props,
  };
}
