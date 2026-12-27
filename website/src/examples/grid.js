import { Column, Grid, Text } from "sone";

const box = (area, color, ink = "#111") =>
  Column(Text(area).size(20).weight(600).color(ink))
    .gridArea(area)
    .padding(20)
    .bg(color);

export default Grid(
  box("header", "#111", "white"),
  box("menu", "#f5b82e"),
  box("main", "#f6f3e8"),
  box("map", "#e8452c", "white"),
  box("notes", "#0b4a3f", "white"),
)
  .areas("header header header", "menu main main", "menu map notes")
  .columns("150px 1fr 1fr")
  .rows("72px 150px 90px")
  .gap(10)
  .width(640);
