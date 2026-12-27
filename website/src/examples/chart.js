import { Column, Row, Text } from "sone";

const rain = { Jan: 8, Feb: 10, Mar: 40, Apr: 77, May: 134, Jun: 155 };

const bars = Object.entries(rain).map(([month, amount]) =>
  Column(
    Text(`${amount}`).size(15).weight(600),
    Column().height(amount * 1.4).width("100%").bg("#e8452c"),
    Text(month).size(15),
  )
    .gap(8)
    .flex(1)
    .alignItems("center"),
);

export default Column(
  Text("Rain in millimetres").size(24).weight(600),
  Row(...bars).gap(14).alignItems("flex-end"),
)
  .gap(28)
  .width(600)
  .padding(40)
  .bg("white");
