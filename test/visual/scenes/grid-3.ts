// Grid tracks, areas, flow and alignment, each next to the code it shows.
import type { GridNode, SoneNode } from "../../../src/index.ts";
import { Column, Grid, Text } from "../../../src/index.ts";
import { writeCanvasToFile } from "../utils.ts";

const COLORS = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a"];

const cell = (label: string | number, i = 0) =>
  Column(Text(String(label)).size(12).weight("bold").color("white"))
    .bg(COLORS[i % COLORS.length])
    .rounded(6)
    .padding(8);
const cells = (count: number) =>
  Array.from({ length: count }, (_, i) => cell(i + 1, i));

const example = (code: string, grid: GridNode) =>
  Column(
    Text(code).font("GeistMono").size(11).color("#475569"),
    grid.gap(6).bg("#e2e8f0").padding(6).rounded(8),
  ).gap(6);

const heading = (title: string) =>
  Text(title).size(16).weight("bold").color("#0f172a");
const half = (...children: SoneNode[]) => Column(...children).gap(12);

const tracks = half(
  heading("Tracks"),
  example(
    '.columns("minmax(120px, 2fr) 1fr 25%")',
    Grid(...cells(3)).columns("minmax(120px, 2fr) 1fr 25%"),
  ),
  example(
    '.columns("repeat(auto-fill, minmax(70px, 1fr))")',
    Grid(...cells(4)).columns("repeat(auto-fill, minmax(70px, 1fr))"),
  ),
  example(
    '.columns("repeat(auto-fit, minmax(70px, 1fr))")',
    Grid(...cells(4)).columns("repeat(auto-fit, minmax(70px, 1fr))"),
  ),
  example(
    '.columns("max-content fit-content(90px) auto").justifyContent("stretch")',
    Grid(
      cell("max-content", 0),
      cell("fit-content wraps here", 1),
      cell("auto takes the rest", 2),
    )
      .columns("max-content fit-content(90px) auto")
      .justifyContent("stretch"),
  ),
);

const areas = half(
  heading("Areas"),
  example(
    '.areas("head head head", "nav main side", "nav foot foot")',
    Grid(
      cell("head", 0).gridArea("head"),
      cell("nav", 1).gridArea("nav"),
      cell("main", 2).gridArea("main"),
      cell("side", 3).gridArea("side"),
      cell("foot", 4).gridArea("foot"),
    )
      .areas("head head head", "nav main side", "nav foot foot")
      .columns("70px 1fr 90px")
      .rows("auto 80px auto"),
  ),
  heading("Overlapping cells"),
  example(
    ".gridColumn(1, 3).gridRow(1)",
    Grid(
      cell("", 0).gridColumn(1, 3).gridRow(1).height(60).opacity(0.35),
      cell("over it", 2)
        .gridColumn(2, 2)
        .gridRow(1)
        .justifySelf("end")
        .alignSelf("end"),
    ).columns("repeat(4, 1fr)"),
  ),
);

const wide = () =>
  cells(7).map((item, i) => (i % 3 === 1 ? item.gridColumn(1, 2) : item));
const spanning = () =>
  cells(6).map((item, i) =>
    i % 2 === 1 ? item.apply({ gridColumnSpan: 2 }) : item,
  );

const flow = half(
  heading("Flow"),
  example('.autoFlow("row")', Grid(...spanning()).columns("repeat(4, 1fr)")),
  example(
    '.autoFlow("dense")',
    Grid(...wide())
      .columns("repeat(4, 1fr)")
      .autoFlow("dense"),
  ),
  example(
    '.rows("auto auto").autoFlow("column").autoColumns("1fr")',
    Grid(...cells(7))
      .rows("auto auto")
      .autoFlow("column")
      .autoColumns("1fr"),
  ),
  example(
    '.direction("rtl")',
    Grid(...cells(5))
      .columns("repeat(3, 1fr)")
      .direction("rtl"),
  ),
);

const small = (align: "start" | "center" | "end" | "stretch", i: number) =>
  cell(align, i).justifySelf(align).alignSelf(align);

const alignment = half(
  heading("Alignment"),
  example(
    ".justifySelf(…).alignSelf(…)",
    Grid(
      small("start", 0),
      small("center", 1),
      small("end", 2),
      small("stretch", 3),
    )
      .columns("1fr 1fr")
      .rows("56px 56px"),
  ),
  example(
    '.justifyItems("center").alignItems("end")',
    Grid(cell("a", 0), cell("b", 1).padding(18, 8), cell("c", 2))
      .columns("repeat(3, 1fr)")
      .justifyItems("center")
      .alignItems("end"),
  ),
  example(
    '.justifyContent("space-between")',
    Grid(...cells(6))
      .columns("repeat(3, 60px)")
      .justifyContent("space-between"),
  ),
);

const root = Grid(tracks, areas, flow, alignment)
  .columns("repeat(auto-fit, minmax(380px, 1fr))")
  .gap(28)
  .padding(28)
  .width(900)
  .bg("#f8fafc");

await writeCanvasToFile(root, import.meta.url);
