import { Column, Photo } from "sone";

// In gray and multiplied with the color behind it, a photo looks like a print.
export default Column(
  Photo("/images/kouprey.jpg")
    .width(560)
    .grayscale(1)
    .contrast(1.5)
    .brightness(1.25)
    .blendMode("multiply"),
)
  .padding(40)
  .bg("#f5b82e");
