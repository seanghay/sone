import { Column, Row, Text } from "../../../src/index.ts";
import { writeCanvasToFile } from "../utils.ts";

const card = (title: string, node: ReturnType<typeof Text>) =>
  Column(
    Text(title).font("GeistMono").size(12).weight("bold").color("#6d4c41"),
    node,
  )
    .gap(10)
    .width(300)
    .padding(18)
    .bg("white")
    .borderColor("#d7c4b6")
    .borderWidth(2)
    .rounded(18);

const letter =
  "Thank you for your order.\n\nIt ships tomorrow morning, and you can follow it from your account.\n\nសូមអរគុណ!";
const headline = "A headline that is far too long for one line";
const fitted = (text: string) =>
  Text(text).size(24).weight("bold").textWrap("nowrap");

const root = Column(
  Text("Paragraph spacing and autofit limits").size(26).weight("bold"),
  Row(
    card("no spacing", Text(letter).size(14).lineHeight(1.4)),
    card(
      "paragraphSpacing(12)",
      Text(letter).size(14).lineHeight(1.4).paragraphSpacing(12),
    ),
    card(
      "indent + justify + 6",
      Text(letter)
        .size(14)
        .lineHeight(1.4)
        .indent(20)
        .align("justify")
        .paragraphSpacing(6),
    ),
  ).gap(16),
  Row(
    card("autofit()", fitted("Short").autofit()),
    card("autofit().maxSize(40)", fitted("Short").autofit().maxSize(40)),
    card(
      "minSize(18) + ellipsis",
      fitted(headline).textOverflow("ellipsis").autofit().minSize(18),
    ),
  )
    .gap(16)
    .alignItems("flex-start"),
)
  .gap(20)
  .padding(32)
  .bg("#f5ede4");

await writeCanvasToFile(root, import.meta.url);
