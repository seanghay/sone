/** An image for links to a page, 1200 × 630 pixels. */
import { Column, createSone, Noise, Photo, Row, Text, TextDefault } from "sone";
import { fonts, kouprey, logo, save } from "./fixtures.js";

const image = ({ title, author, date }) =>
  TextDefault(
    Row(
      Column(
        Row(Photo(logo).size(48), Text("Sone Journal").size(26).weight(600))
          .gap(14)
          .alignItems("center"),
        Text(title)
          .size(76)
          .weight("bold")
          .lineHeight(1.15)
          .textWrap("balance")
          // Long titles become smaller until they fit.
          .autofit()
          .minSize(36)
          .maxSize(76)
          .flex(1),
        Text(`${author} · ${date}`).size(26).color("rgb(255 255 255 / 70%)"),
      )
        .flex(1)
        .gap(36)
        .padding(64),
      Photo(kouprey).width(400).height("100%").scaleType("cover", "end"),
    )
      .size(1200, 630)
      .bg(
        "#0b1020",
        "radial-gradient(circle at 0% 0%, #2563eb, transparent 60%)",
        Noise({ opacity: 0.12 }),
      ),
  )
    .font("Google Sans", "Khmer")
    .color("white");

const sone = await createSone({ fonts });

const jpg = await sone(
  image({
    title: "Looking for the kouprey, the forest ox of Cambodia",
    author: "Sopheak Chan",
    date: "27 December 2026",
  }),
).jpg({ quality: 0.9 });
await save("social-image.jpg", jpg);
