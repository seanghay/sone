import { Column, Photo, Row, Text } from "sone";
import { qrcode } from "sone/qrcode";

export default Row(
  Column(
    Text("Admit one").size(16),
    Text("Night of short films").size(38).weight(600).lineHeight(1.1),
    Text("Hall 2, Saturday at 19:00").size(16),
  )
    .gap(14)
    .width(360)
    .padding(32),
  Column(Photo(qrcode("https://example.com/ticket/41")).size(130))
    .justifyContent("center")
    .padding(32)
    .borderWidth(0, 0, 0, 3)
    .borderStyle("dashed")
    .borderColor("white"),
)
  .rounded(18)
  .corner("scoop")
  .bg("#f5b82e");
