import { Column, Span, Text } from "sone";

export default Column(
  Text(
    "One text can be ",
    Span("bold").weight(700),
    ", ",
    Span("underlined").underline(),
    ", ",
    Span("in color").color("#e8452c"),
    ", ",
    Span(" marked ").highlight("#f5b82e"),
    " or ",
    Span("struck out").lineThrough().color("#77756f"),
    ", and still break its lines as one.",
  )
    .size(34)
    .weight(500)
    .lineHeight(1.35)
    .letterSpacing("-0.01em"),
)
  .width(640)
  .padding(40)
  .bg("white");
