/**
 * The builder API: functions such as `Column()` and `Text()` return plain nodes
 * whose methods set properties.
 */
import type {
  ClipGroupNode,
  ColumnNode,
  GridNode,
  RowNode,
} from "./containers.ts";
import type { ListItemNode, ListNode } from "./list.ts";
import type { PathNode } from "./path.ts";
import type { PhotoNode } from "./photo.ts";
import type { TableCellNode, TableNode, TableRowNode } from "./table.ts";
import type { TextDefaultNode, TextNode } from "./text.ts";

export * from "./background.ts";
export * from "./containers.ts";
export type {
  AlignContent,
  AlignItems,
  BlendMode,
  BorderStyle,
  ColorValue,
  FlexDirection,
  GridSpan,
  JustifyContent,
  LayoutPositionType,
  LayoutProps,
  NonUndefined,
  PositionX,
  PositionY,
} from "./layout.ts";
export * from "./list.ts";
export * from "./path.ts";
export * from "./photo.ts";
export * from "./table.ts";
export * from "./text.ts";

/**
 * Union of all possible Sone node types
 */
export type SoneNode =
  | ColumnNode
  | RowNode
  | GridNode
  | TextNode
  | TextDefaultNode
  | PhotoNode
  | PathNode
  | TableNode
  | TableRowNode
  | TableCellNode
  | ListNode
  | ListItemNode
  | ClipGroupNode
  | null
  | undefined;
