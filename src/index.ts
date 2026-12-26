/**
 * Sone — a declarative Canvas layout engine on Skia, driven from Rust.
 *
 * On Node.js it runs as a native addon, with WebAssembly as the fallback.
 * Browsers and edge runtimes use the same engine as WebAssembly, so output is
 * the same everywhere.
 *
 * If a bundler does not emit `sone.wasm`, or the runtime cannot load it from
 * next to the code, say where it is first:
 *
 * @example
 * import { configureSkia, sone, Font, Column, Text } from "sone";
 * configureSkia({ wasmFile: "https://cdn.example.com/sone.wasm" });
 * await Font.load("Inter", "/fonts/Inter-Regular.ttf");
 * const png = await sone(Column(Text("Hello"))).png();
 */
export type {
  ExportOptions,
  OutputFormat,
  PdfOptions,
} from "./canvas/canvas.ts";
export { SoneCanvas } from "./canvas/canvas.ts";
export { SoneImage } from "./canvas/image.ts";
export { SonePath } from "./canvas/path.ts";
export { fontBuilder } from "./css/font.ts";
export type { CssShadowProperties } from "./css/shadow.ts";
export type { Length, LengthPercentage, LengthUnit } from "./css/units.ts";
export { configureSkia, getSkia } from "./engine/load.ts";
export * from "./nodes/index.ts";
export type {
  SoneMetadata,
  SoneMetadataBox,
  SoneMetadataLine,
  SoneMetadataNode,
  SoneMetadataParagraph,
  SoneMetadataSegment,
  SoneMetadataSides,
  SoneMetadataTransform,
} from "./render/metadata.ts";
export { TEXT_DEFAULTS } from "./render/metadata.ts";
export type {
  FontSource,
  SoneHeaderFooter,
  SonePageInfo,
  SoneRenderConfig,
} from "./render/render.ts";
export { render, renderPages, renderWithMetadata } from "./render/render.ts";
export type { Sone, SoneFonts, SoneOutputs } from "./sone.ts";
export { createSone, Font, sone } from "./sone.ts";
export * from "./tools/dataset.ts";
export * from "./tools/linebreak.ts";
export * from "./tools/qrcode.ts";
