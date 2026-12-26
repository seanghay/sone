/**
 * Images.
 */
import type { SoneImage } from "../canvas/image.ts";
import {
  type ColorValue,
  type LayoutProps,
  type LayoutPropsBuilder,
  layoutPropsBuilder,
  type NonUndefined,
} from "./layout.ts";

/**
 * Image display properties
 */
export interface PhotoProps extends LayoutProps {
  /** maintain original width/height ratio */
  preserveAspectRatio?: boolean;
  /** how image fits container */
  scaleType?: "cover" | "fill" | "contain";
  scaleAlignment?: number;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  fill?: ColorValue;

  /** image source */
  src?: string | Uint8Array | SoneImage;

  /** resolved image (set during compilation) */
  image?: SoneImage;

  /** `pixelated` keeps hard edges when scaling, for QR codes and pixel art */
  imageRendering?: "auto" | "pixelated";

  /** SVG path string to clip the image (path coords relative to photo top-left) */
  clipPath?: string;
}

export interface PhotoPropsBuilder<T>
  extends LayoutPropsBuilder<T, PhotoProps> {
  scaleType(
    value: NonUndefined<PhotoProps["scaleType"]>,
    alignment?: NonUndefined<PhotoProps["scaleAlignment"]>,
  ): T;

  scaleType(
    value: NonUndefined<PhotoProps["scaleType"]>,
    alignment?: "center" | "end" | "start",
  ): T;

  preserveAspectRatio(
    value?: NonUndefined<PhotoProps["preserveAspectRatio"]>,
  ): T;
  flipHorizontal(value?: NonUndefined<PhotoProps["flipHorizontal"]>): T;
  flipVertical(value?: NonUndefined<PhotoProps["flipVertical"]>): T;
  fill(value: NonUndefined<PhotoProps["fill"]>): T;
  /** How to scale the image: smoothly, or `pixelated` with hard edges */
  imageRendering(value: NonUndefined<PhotoProps["imageRendering"]>): T;
  clipPath(value: string): T;
}

/**
 * Image display node
 */
export interface PhotoNode extends PhotoPropsBuilder<PhotoNode> {
  id: number;
  type: "photo";
}

/**
 * Creates an image display node
 * @param src - image URL or buffer data, resolved before rendering
 * @example Photo("./image.jpg").size(200, 100).scaleType("cover")
 */
export function Photo(src: string | Uint8Array): PhotoNode {
  const props: PhotoProps = { src };

  return {
    id: -1,
    type: "photo",
    ...layoutPropsBuilder(props),
    scaleType(value, alignment) {
      props.scaleType = value;
      if (typeof alignment === "string") {
        switch (alignment) {
          case "center":
            props.scaleAlignment = 1 / 2;
            break;
          case "end":
            props.scaleAlignment = 1;
            break;
          case "start":
            props.scaleAlignment = 0;
            break;
        }
      } else {
        props.scaleAlignment = alignment;
      }
      return this;
    },
    preserveAspectRatio(value = true) {
      props.preserveAspectRatio = value;
      return this;
    },
    flipVertical(value = true) {
      props.flipVertical = value;
      return this;
    },
    flipHorizontal(value = true) {
      props.flipHorizontal = value;
      return this;
    },
    fill(value) {
      props.fill = value;
      return this;
    },
    imageRendering(value) {
      props.imageRendering = value;
      return this;
    },
    clipPath(value: string) {
      props.clipPath = value;
      return this;
    },
  };
}
