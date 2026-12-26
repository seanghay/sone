import {
  type BorderStyle,
  Column,
  Grid,
  Photo,
  Row,
  type SoneNode,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "../../../src/index.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

const photo = () => Photo(relative("../fixtures/images/kouprey.jpg"));
const icon = () => Photo(relative("../fixtures/images/check.svg"));

const item = (name: string, node: SoneNode) =>
  Column(node, Text(name).size(9).color("#475569")).gap(8);

const section = (title: string, ...children: SoneNode[]) =>
  Column(
    Text(title).size(15).weight("bold"),
    Grid(...children)
      .columns("1fr", "1fr", "1fr", "1fr", "1fr", "1fr")
      .columnGap(18)
      .rowGap(14),
  ).gap(10);

const box = () => Column().height(70).bg("#f1f5f9");

const styles: BorderStyle[] = ["solid", "dashed", "dotted", "double"];

const cell = (text: string) => TableCell(Text(text)).padding(4, 8);

const root = TextDefault(
  Column(
    section(
      "Borders",
      ...styles.flatMap((style) => [
        item(
          `${style} 6px`,
          box().borderWidth(6).borderStyle(style).borderColor("#be123c"),
        ),
        item(
          `${style}, rounded`,
          box()
            .borderWidth(4)
            .borderStyle(style)
            .borderColor("#1d4ed8")
            .rounded(18),
        ),
      ]),
      item(
        "a color per side",
        box().borderWidth(10).borderColor("red", "lime", "blue", "gold"),
      ),
      item(
        "a width per side, rounded",
        box().borderWidth(2, 14, 8, 5).borderColor("teal").rounded(24),
      ),
      item(
        "one side, rounded",
        box().borderWidth(0, 0, 0, 8).borderColor("#7c3aed").rounded(12),
      ),
      item(
        "a style per side",
        box()
          .borderWidth(6)
          .borderStyle("solid", "dashed", "double", "dotted")
          .borderColor("red", "teal", "blue", "black"),
      ),
      item(
        "none above",
        box().borderWidth(6).borderStyle("none", "solid", "solid", "solid"),
      ),
      item(
        "cut corners",
        box()
          .borderWidth(3, 9)
          .borderColor("#b45309")
          .rounded(16)
          .corner("cut"),
      ),
      item(
        "smooth corners",
        box()
          .borderWidth(8)
          .borderColor("#0f766e")
          .rounded(28)
          .borderSmoothing(1),
      ),
      item(
        "outline",
        box().outline(3, "solid", "#0ea5e9").outlineOffset(4).rounded(10),
      ),
      item(
        "outline inside",
        box().outline(2, "dashed", "#0ea5e9").outlineOffset(-9),
      ),
      item(
        "table",
        Table(
          TableRow(cell("a"), cell("b"), cell("c")),
          TableRow(cell("d"), cell("e"), cell("f")),
        )
          .borderWidth(1)
          .borderStyle("dashed")
          .borderColor("#64748b"),
      ),
    ),
    section(
      "Backgrounds",
      item("20px", box().bg({ image: photo(), size: 20 })),
      item(
        "24px, space",
        box().bg({ image: icon(), size: "24px", repeat: "space" }),
      ),
      item(
        "24px, round",
        box().bg({ image: icon(), size: "24px", repeat: "round" }),
      ),
      item(
        "right 8px bottom 8px",
        box().bg({
          image: icon(),
          size: 26,
          position: "right 8px bottom 8px",
          repeat: "no-repeat",
        }),
      ),
      item(
        "contain, center",
        box().bg({
          image: photo(),
          size: "contain",
          position: "center",
          repeat: "no-repeat",
        }),
      ),
      item(
        "repeat-x",
        box().bg({
          image: icon(),
          size: 22,
          position: "0 50%",
          repeat: "repeat-x",
        }),
      ),
      item(
        "checks",
        box().bg({
          image: "repeating-conic-gradient(#cbd5e1 0 25%, white 0 50%)",
          size: "16px 16px",
        }),
      ),
      item(
        "dots",
        box().bg({
          image: "radial-gradient(circle, #334155 1.5px, transparent 2px)",
          size: "10px 10px",
        }),
      ),
      item(
        "under a border",
        box()
          .bg({ image: photo(), size: 30 })
          .borderWidth(8)
          .borderColor("rgb(0 0 0 / 40%)")
          .rounded(14),
      ),
      item(
        "layers",
        box().bg(
          "linear-gradient(#fef3c7, #fbbf24)",
          {
            image: "linear-gradient(#0002 0 1px, transparent 0)",
            size: "10px 10px",
          },
          {
            image: "linear-gradient(90deg, #0002 0 1px, transparent 0)",
            size: "10px 10px",
          },
        ),
      ),
    ),
    section(
      "Photo position",
      ...(
        [
          ["cover", "left", "center"],
          ["cover", "right", "center"],
          ["cover", "50%", "0%"],
          ["contain", "right", "center"],
          ["contain", 10, "center"],
        ] as const
      ).map(([fit, x, y]) =>
        item(
          `${fit}, ${x} ${y}`,
          photo()
            .size(fit === "cover" ? 60 : 125, 70)
            .bg("#e2e8f0")
            .scaleType(fit)
            .objectPosition(x, y),
        ),
      ),
    ),
    Column(
      Text("Transforms").size(15).weight("bold"),
      Row(
        ...[
          box().rotate(12),
          box().rotate(12).transformOrigin("left", "top"),
          box().skew(15),
          box().skew(0, 8),
          box().scale(0.6).transformOrigin("right", "bottom"),
          box().translateX("10%").rotate(-6).scale(0.8).skew(10),
        ].map((node) =>
          Column(node.size(90, 60).bg("linear-gradient(#38bdf8, #6366f1)"))
            .borderWidth(1)
            .borderStyle("dashed")
            .borderColor("#94a3b8"),
        ),
      ).gap(45),
    ).gap(24),
  )
    .gap(28)
    .padding(32, 32, 60)
    .width(900)
    .bg("white"),
).size(12);

await writeCanvasToFile(root, import.meta.url, 0.8);
