import { Column, Text } from "sone";

export default Column(
  Text("Kampot").size(44).weight(600),
  Text("កំពត").font("Moul").size(26),
  Text("31°").size(120).weight(600),
)
  .width(300)
  .padding(28)
  .bg("#f5b82e");
