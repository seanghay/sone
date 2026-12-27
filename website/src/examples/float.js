import { Column, Photo, Text } from "sone";

export default Column(
  Text("The forest ox").size(40).weight(600).letterSpacing("-0.03em"),
  Text(
    Photo("/images/kouprey.jpg")
      .width(260)
      .float("right")
      .marginLeft(20)
      .marginBottom(8),
    "The kouprey is a wild ox from the forests of Cambodia, and the national animal. The male has horns that spread at the tips into a fringe, which looks like an old brush. A text makes room for its picture, line by line, and uses the whole width again as soon as it has passed it. The picture is part of the text, so it moves along when the words before it change.",
  )
    .size(17)
    .lineHeight(1.6),
)
  .gap(16)
  .width(640)
  .padding(40)
  .bg("white");
