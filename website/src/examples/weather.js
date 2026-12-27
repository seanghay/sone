import { Column, Row, Text } from "sone";

export default Column(
  Text("Phnom Penh")
    .size(44)
    .weight(600)
    .letterSpacing("-0.03em"),
  Text("ភ្នំពេញ").font("Moul").size(26),
  Row(
    Text("31°")
      .size(120)
      .weight(600)
      .lineHeight(1)
      .flex(1),
    Text("Sunny\nuntil six").size(20).align("right"),
  )
    .alignItems("flex-end")
    .marginTop(56),
)
  .width(400)
  .padding(32)
  .bg("#f5b82e");
