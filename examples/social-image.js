/** An image for links to a page, 1200 × 630 pixels. */
import { Column, createSone, Photo, Text, TextDefault } from "sone";
import { fonts, kouprey, save } from "./fixtures.js";

const INK = "#111111";
const YELLOW = "#f5b82e";

const image = ({ title, author, date }) =>
  TextDefault(
    Column(
      // In gray and multiplied with the yellow, a photo looks like a print.
      Photo(kouprey)
        .width(610)
        .grayscale(1)
        .contrast(1.5)
        .brightness(1.25)
        .blendMode("multiply")
        .position("absolute")
        .right(40)
        .bottom(0),
      Text(title)
        .size(88)
        .weight(600)
        .lineHeight(1)
        .letterSpacing("-0.035em")
        .textWrap("balance")
        // Long titles become smaller until they fit.
        .autofit()
        .minSize(40)
        .maxSize(88)
        .height(190),
      Column(Text(author).weight(600), Text(date))
        .gap(4)
        .flex(1)
        .justifyContent("flex-end"),
    )
      .size(1200, 630)
      .padding(56)
      .bg(YELLOW),
  )
    .font("Google Sans", "Khmer")
    .size(26)
    .color(INK);

const sone = await createSone({ fonts });

const jpg = await sone(
  image({
    title: "Looking for the kouprey, the forest ox of Cambodia",
    author: "Sopheak Chan",
    date: "27 December 2026",
  }),
).jpg({ quality: 0.9 });
await save("social-image.jpg", jpg);
