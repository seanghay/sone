import { Column, Row, Span, Text, type TextNode } from "../../../src/index.ts";
import { writeCanvasToFile } from "../utils.ts";

const card = (title: string, ...nodes: TextNode[]) =>
  Column(
    Text(title).font("GeistMono").size(12).weight("bold").color("#33691e"),
    ...nodes,
  )
    .gap(8)
    .width(300)
    .padding(18)
    .bg("white")
    .borderColor("#c5d6b0")
    .borderWidth(2)
    .rounded(18);

const english = (text = "Condensed text") => Text(text).size(24);
const khmer = () => Text("ភាសាខ្មែរមានអក្សរស្អាត").font("NotoSansKhmer").size(24);
const arabic = () => Text("النص العربي").font("NotoSansArabic").size(24);
const name = () =>
  Text("Alexandra Chen-Rodriguez").size(28).weight("bold").textWrap("nowrap");

const root = Column(
  Text("Condensed text").size(26).weight("bold"),
  Row(
    card("normal", english(), khmer(), arabic()),
    card(
      "textScale(0.75)",
      english().textScale(0.75),
      khmer().textScale(0.75),
      arabic().textScale(0.75),
    ),
    card(
      'fontVariation("wdth", 62.5)',
      english(),
      khmer().fontVariation("wdth", 62.5),
      arabic().fontVariation("wdth", 62.5),
    ),
  ).gap(16),
  Row(
    card(
      "textScale(1.3) + paints",
      english("Gradient")
        .textScale(1.3)
        .color("linear-gradient(90deg, #f97316, #c026d3)"),
      english("Outline")
        .textScale(1.3)
        .color("white")
        .strokeColor("#33691e")
        .strokeWidth(3),
      Text("Mixed ", Span("narrow").textScale(0.6).underline(), " text").size(
        24,
      ),
    ),
    card(
      "letterSpacing in em",
      english("-0.05em").letterSpacing("-0.05em"),
      english("0.1em").letterSpacing("0.1em"),
      english("0.1em").size(14).letterSpacing("0.1em"),
    ),
    card(
      "autofit / + minTextScale(0.8)",
      name().autofit(),
      name().autofit().minTextScale(0.8),
    ),
  ).gap(16),
)
  .gap(20)
  .padding(32)
  .bg("#eef3e6");

await writeCanvasToFile(root, import.meta.url);
