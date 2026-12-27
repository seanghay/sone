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
  type PositionX,
  type PositionY,
  positionOf,
} from "./layout.ts";
import { REMOVED_FROM_PHOTOS } from "./renamed.ts";

/**
 * Image display properties
 */
export interface PhotoProps extends LayoutProps {
  /** how image fits container */
  scaleType?: "cover" | "fill" | "contain";
  scaleAlignment?: number;
  /** Where the image goes in its box. Wins over `scaleAlignment`. */
  objectPosition?: string;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  fill?: ColorValue;

  /** image source */
  src?: string | Uint8Array | SoneImage;

  /** resolved image (set during compilation) */
  image?: SoneImage;

  /** `pixelated` keeps hard edges when scaling, for QR codes and pixel art */
  imageRendering?: "auto" | "pixelated";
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

  /** Mirror the image from left to right */
  flipHorizontal(value?: NonUndefined<PhotoProps["flipHorizontal"]>): T;
  /** Mirror the image from top to bottom */
  flipVertical(value?: NonUndefined<PhotoProps["flipVertical"]>): T;
  /** @deprecated It has no effect. Use `.bg()` for a color behind the image. */
  fill(value: NonUndefined<PhotoProps["fill"]>): T;
  /** How to scale the image: smoothly, or `pixelated` with hard edges */
  imageRendering(value: NonUndefined<PhotoProps["imageRendering"]>): T;
  /**
   * Where the image goes in its box when it is cropped or does not fill it
   * @example Photo(src).scaleType("cover").objectPosition("center", "top")
   * @example Photo(src).scaleType("contain").objectPosition("100%", 10)
   */
  objectPosition(x: PositionX, y?: PositionY): T;
}

/**
 * Image display node
 */
export interface PhotoNode extends PhotoPropsBuilder<PhotoNode> {
  id: number;
  type: "photo";
}

/**
 * Creates an image display node. With only a width or only a height, the other
 * follows from the shape of the image, or from `.aspectRatio()`. Without both, it
 * is as large as the image.
 * @param src - image URL or buffer data, resolved before rendering
 * @example Photo("./image.jpg").width("100%")
 * @example Photo("./image.jpg").size(200, 100).scaleType("cover")
 */
export function Photo(src: string | Uint8Array): PhotoNode {
  const props: PhotoProps = { src };

  return {
    id: -1,
    type: "photo",
    ...layoutPropsBuilder(props),
    ...REMOVED_FROM_PHOTOS,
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
    objectPosition(x, y = "center") {
      props.objectPosition = positionOf(x, y);
      return this;
    },
  };
}
