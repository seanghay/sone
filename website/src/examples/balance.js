import { Column, Row, Text } from "sone";

const title = "Lines of the same length are easier to read";

const card = (name, wrap) =>
  Column(
    Text(title).size(28).weight(600).lineHeight(1.15).textWrap(wrap),
    Text(`.textWrap("${wrap}")`).size(14).color("#77756f"),
  )
    .gap(20)
    .justifyContent("space-between")
    .width(300)
    .padding(28)
    .bg("white");

export default Row(card("Default", "wrap"), card("Balanced", "balance"))
  .gap(2)
  .bg("#d9d7d1");
