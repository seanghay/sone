import { Column, Photo, Row } from "../../../src/index.ts";
import { qrcode } from "../../../src/qrcode.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

const imageUrl = relative("../fixtures/images/kouprey.jpg");
const svgUrl = relative("../fixtures/images/tiger.svg");

console.time("render to file");

const root = Column(
  //
  Column(
    //
    Column()
      .flex(1)
      .rounded(20)
      .cornerSmoothing(0.7)
      .bg("white"),
    //
    Row(
      Column()
        .bg("lightgreen")
        .size(50)
        .rounded(14)
        .borderColor("teal")
        .borderWidth(2),
      Column().bg("salmon").height(50).rounded(14).flex(1),
      Column().bg("orange").size(50).rounded(14),
    ).gap(10),
  )
    .gap(20)
    .padding(20)
    .size(420, 300)
    .bg("khaki")
    .rounded(28)
    .borderColor("chocolate")
    .borderWidth(4)
    .rotate(20),
  // image
  Photo(imageUrl)
    .width(300)
    .preserveAspectRatio()
    .rounded(30)
    .cornerSmoothing(0.7)
    .flipVertical()
    .flipHorizontal()
    .borderColor("tomato")
    .borderWidth(4),
  Row(
    //
    Photo(imageUrl)
      .size(200)
      .scaleType("cover")
      .rounded(40)
      .cornerSmoothing(0.7)
      .scaleType("contain")
      .bg("thistle"),
    //
    Photo(imageUrl)
      .size(300, 200)
      .scaleType("cover"),
  ).gap(20),
  //
  Photo(imageUrl)
    .size(150, 220)
    .scaleType("cover"),
  Photo(svgUrl).width(400).preserveAspectRatio(),
  Photo(qrcode("hello")),
)
  .bg("tan")
  .padding(20)
  .gap(20);

await writeCanvasToFile(root, import.meta.url);
