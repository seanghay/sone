import {
  Column,
  Grid,
  Photo,
  Row,
  type SoneNode,
  Text,
  TextDefault,
} from "../../../src/index.ts";
import { qrcode } from "../../../src/qrcode.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

const label = (text: string) => Text(text).size(9).color("#475569");

const swatch = (value: string) =>
  Column(Column().height(70).bg(value), label(value).height(34)).gap(6);

const box = (name: string, node: SoneNode) =>
  Column(Column(node).padding(14), label(name)).alignItems("center");

const card = (shadow: string) =>
  box(shadow, Column().size(70).rounded(14).bg("white").shadow(shadow));

const section = (title: string, ...children: SoneNode[]) =>
  Column(
    Text(title).size(15).weight("bold"),
    Grid(...children)
      .columns("1fr", "1fr", "1fr", "1fr", "1fr", "1fr")
      .columnGap(14)
      .rowGap(10),
  ).gap(10);

const stripes = `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8">${[
  0, 1, 2, 3, 4, 5, 6, 7,
]
  .map((y) =>
    [0, 1, 2, 3]
      .map(
        (x) => `<rect x="${x * 2 + (y % 2)}" y="${y}" width="1" height="1"/>`,
      )
      .join(""),
  )
  .join("")}</svg>`;

const root = TextDefault(
  Column(
    section(
      "Gradients",
      swatch("linear-gradient(90deg, red 0px, blue 50px)"),
      swatch("linear-gradient(to top right, red, white, blue)"),
      swatch("radial-gradient(#fde68a, #b45309)"),
      swatch("radial-gradient(circle 30px at 30% 40%, white, #1d4ed8)"),
      swatch("radial-gradient(closest-side, #22c55e 98%, #dcfce7)"),
      swatch("conic-gradient(from 45deg, red, yellow, lime, aqua, blue, red)"),
      swatch("conic-gradient(#0ea5e9 62%, #e0f2fe 0)"),
      swatch("repeating-linear-gradient(45deg, #111 0 6px, #facc15 0 12px)"),
      swatch("repeating-radial-gradient(circle, #be185d 0 4px, white 0 8px)"),
      swatch("repeating-conic-gradient(#334155 0 15deg, #e2e8f0 0 30deg)"),
      swatch("linear-gradient(90deg, red, transparent)"),
      swatch("linear-gradient(red 30%, blue 30% 60%, lime 0)"),
    ),
    section(
      "Color spaces",
      swatch("linear-gradient(90deg, red, lime)"),
      swatch("linear-gradient(90deg in oklab, red, lime)"),
      swatch("linear-gradient(90deg in oklch, red, lime)"),
      swatch("linear-gradient(90deg in hsl longer hue, red, lime)"),
      swatch("linear-gradient(90deg in srgb-linear, red, lime)"),
      swatch("linear-gradient(90deg in lab, red, lime)"),
      swatch("oklch(70% 0.15 200)"),
      swatch("lab(60% 60 -40)"),
      swatch("hwb(150 10% 20%)"),
      swatch("rgb(255 0 0 / 40%)"),
      swatch("color(display-p3 0 1 0)"),
      swatch("color-mix(in oklab, blue 40%, white)"),
    ),
    section(
      "Shadows",
      card("0 4px 12px rgb(0 0 0 / 35%)"),
      card("0 0 0 6px #93c5fd"),
      card("0 14px 6px -8px #0f172a"),
      card("inset 0 3px 8px rgb(0 0 0 / 50%)"),
      card("inset 0 0 0 5px tomato, 6px 6px 0 #0f172a"),
      box(
        "see-through",
        Column().size(70).rounded(14).shadow("0 4px 14px 2px #7c3aed"),
      ),
    ),
    section(
      "Photos and filters",
      box(
        "shrunk",
        Photo(relative("../fixtures/images/kouprey.jpg"))
          .size(70)
          .scaleType("cover"),
      ),
      box("8px svg, enlarged", Photo(Buffer.from(stripes)).size(70)),
      box(
        "pixelated",
        Photo(Buffer.from(stripes)).size(70).imageRendering("pixelated"),
      ),
      box("qr", Photo(qrcode("sone")).size(70).imageRendering("pixelated")),
      box("blur(4px)", Column().size(70).bg("#0f172a").blur(4)),
      box("blur(0.1in)", Column().size(70).bg("#0f172a").blur("0.1in")),
    ),
    Column(
      Text("Units").size(15).weight("bold"),
      ...(
        ["1in", "2.54cm", "25.4mm", "72pt", "6pc", "96px", "8em"] as const
      ).map((width) =>
        Row(Column().size(width, "1em").bg("#0ea5e9"), Text(width).size(9)).gap(
          8,
        ),
      ),
      Row(
        Column().size("calc(50% - 20px)", 12).bg("#f97316"),
        Column().size("calc((100% - 40px) / 4)", 12).bg("#84cc16"),
      ).gap(20),
    ).gap(4),
  )
    .gap(22)
    .padding(28)
    .width(900)
    .bg("#f8fafc"),
).size(12);

await writeCanvasToFile(root, import.meta.url);
