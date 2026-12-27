import { Column, Row } from "sone";

const tile = (background) => Column().size(170, 170).bg(background);

export default Row(
  tile("linear-gradient(in oklab 180deg, #e8452c, #f5b82e)"),
  tile("repeating-radial-gradient(circle, #111 0 8px, #f6f3e8 8px 16px)"),
  tile("conic-gradient(#0b4a3f 25%, #f5b82e 0 50%, #0b4a3f 0 75%, #f5b82e 0)"),
).gap(12);
