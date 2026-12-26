// Two columns over several pages: each page is read from left to right before
// the next, and the last one is balanced.
import {
  Column,
  type SonePageInfo,
  Span,
  sone,
  Text,
} from "../../../src/index.ts";
import { save } from "../utils.ts";

const chapter = (number: number) => [
  Text(`${number}. The lake in month ${number}`).size(16).weight("bold"),
  ...Array.from({ length: 3 }, (_, i) =>
    Text(
      Span(`${number}.${i + 1} `)
        .weight("bold")
        .color("#0369a1"),
      "Each year the water of the river turns around and fills the lake, which then is five times as large as before. Fish swim between the trees, and houses that stood on dry land are reached by boat. ".repeat(
        1 + ((number + i) % 3),
      ),
    )
      .size(12)
      .lineHeight(1.5),
  ),
  ...(number !== 1
    ? [
        Column(
          Text("Note").size(12).weight("bold"),
          Text(
            "This box has a border and a background, and goes on in the next column or on the next page if it has to. There it has no border at the top. This one is longer, so that it does. Boats are painted for the races in November, with eyes that look for the way.",
          )
            .size(12)
            .lineHeight(1.5),
        )
          .padding(10)
          .gap(4)
          .bg("#e0f2fe")
          .borderWidth(1.5)
          .borderColor("#0284c7")
          .rounded(8),
      ]
    : []),
];

const root = Column(
  Text("A year on the water").size(26).weight("bold"),
  Column(...[1, 2, 3, 4].flatMap(chapter))
    .columnCount(2)
    .columnGap(28)
    .rowGap(10),
  Text("After the columns, the page goes on as wide as before.")
    .size(12)
    .color("#64748b"),
).gap(16);

await save(
  "pages-columns-1.pdf",
  await sone(root, {
    width: 560,
    pageHeight: 520,
    margin: 32,
    background: "white",
    footer: ({ pageNumber, totalPages }: SonePageInfo) =>
      Text(`${pageNumber} / ${totalPages}`).size(10).align("center").padding(6),
  }).pdf(),
);
