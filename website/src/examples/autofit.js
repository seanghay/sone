import { Column, Row, Text } from "sone";

const badge = (name, color) =>
  Column(
    Text("Hello, my name is").size(14),
    Text(name)
      .weight(600)
      .letterSpacing("-0.02em")
      .textWrap("nowrap")
      .autofit()
      .maxSize(64)
      .width("100%")
      .height(80),
  )
    .gap(24)
    .size(270, 180)
    .padding(24)
    .bg(color);

export default Row(
  badge("Bopha", "#f5b82e"),
  badge("Sovannarith", "#f6f3e8"),
).gap(12);
