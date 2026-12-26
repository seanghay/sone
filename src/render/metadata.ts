import type {
  GridProps,
  LayoutProps,
  PathProps,
  PhotoProps,
  SpanNode,
  SpanProps,
  TableCellProps,
  TableProps,
  TextProps,
} from "../nodes/index.ts";

export interface SoneMetadataPosition {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

export interface SoneMetadataSegment {
  tag?: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SoneMetadata {
  tag?: string;
  type: string;
  props:
    | LayoutProps
    | GridProps
    | PhotoProps
    | TextProps
    | PathProps
    | TableProps
    | TableCellProps;

  children: SoneMetadata[] | Array<string | SpanNode>;
  width: number;
  height: number;
  x: number;
  y: number;
  position: SoneMetadataPosition;
  margin: SoneMetadataPosition;
  padding: SoneMetadataPosition;
}

/**
 * Font and advance measurements of one run of text.
 */
export interface SoneTextMetrics {
  width: number;
  fontBoundingBoxAscent: number;
  fontBoundingBoxDescent: number;
}

export interface SoneParagraphLineRun {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SoneParagraphLineSegment {
  metrics: SoneTextMetrics;
  props: SpanProps;
  text: string;
  width: number;
  height: number;
  run?: SoneParagraphLineRun;
  /** true for the gap a tab stop leaves */
  isTab?: boolean;
  /** leader text drawn inside a tab gap (e.g. "..........") */
  tabLeader?: string;
}

export interface SoneParagraphLine {
  baseline: number;
  segments: SoneParagraphLineSegment[];
  spacesCount: number;
  width: number;
  height: number;
}

export interface SoneParagraph {
  width: number;
  height: number;
  lines: SoneParagraphLine[];
  offsetY: number;
  /** Resolved paragraph direction for bidi rendering */
  baseDir?: "ltr" | "rtl";
}

export interface SoneParagraphBlock {
  paragraph: SoneParagraph;
}
