import {
  Column,
  type DecorationStyle,
  Path,
  Photo,
  Row,
  type SoneNode,
  Span,
  Text,
  TextDefault,
} from "../../../src/index.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

const photo = (height: number) =>
  Photo(relative("../fixtures/images/kouprey.jpg")).size(height * 1.5, height);

const item = (name: string, node: SoneNode) =>
  Column(node, Text(name).size(9).color("#475569")).gap(4);

const section = (title: string, ...children: SoneNode[]) =>
  Column(Text(title).size(15).weight("bold"), ...children)
    .gap(12)
    .width(340);

const pill = (text: string, color: string) =>
  Row(Text(text).size(11).color("white").weight(600))
    .padding(1, 7)
    .rounded(9)
    .bg(color);

const dot = (color: string) => Column().size(12).rounded(6).bg(color);

const styles: DecorationStyle[] = [
  "solid",
  "double",
  "dotted",
  "dashed",
  "wavy",
];

const prose =
  "Lines that are justified keep their pattern from one word to the next";

const root = TextDefault(
  Row(
    section(
      "Decorations",
      ...styles.map((style) =>
        Text(
          Span(`${style} type`).underline(2).underlineStyle(style),
          "  ",
          Span("over").overline(2).overlineStyle(style),
          "  ",
          Span("through").lineThrough(2).lineThroughStyle(style),
        )
          .underlineColor("crimson")
          .overlineColor("teal")
          .lineThroughColor("royalblue")
          .underlineOffset(3)
          .size(20)
          .lineHeight(1.6),
      ),
      item(
        "justified",
        Text(Span(prose).underline(2).underlineStyle("wavy"))
          .underlineColor("crimson")
          .underlineOffset(3)
          .align("justify")
          .lineHeight(1.7)
          .width(300),
      ),
      item(
        "right to left",
        Text("שלום ", Span("עולם גדול ").underline("auto"), Span("abc"), " סוף")
          .underlineStyle("dashed")
          .font("NotoSansHebrew")
          .direction("rtl"),
      ),
      item(
        "highlights are behind lines",
        Text(
          Span("one ").underline(4).underlineColor("crimson"),
          Span("two ").highlight("gold").underline(4).underlineColor("crimson"),
          Span("three").highlight("lightblue"),
        ).size(20),
      ),
    ),
    section(
      "Letters",
      item(
        "digits as they are, and aligned",
        Row(
          Text("111.10\n908.45").align("right"),
          Text("111.10\n908.45").align("right").tabularNums(),
        ).gap(40),
      ),
      item("small caps", Text("Small Capitals").smallCaps().size(20)),
      item("fractions", Text("1/2, 3/4 and 15/16").fractions().size(20)),
      item(
        "uppercase, lowercase, capitalize",
        Text(
          Span("Straße ").textTransform("uppercase"),
          Span("SHOUTING ").textTransform("lowercase"),
          Span("it’s a well-known état").textTransform("capitalize"),
        ),
      ),
      item(
        "superscript and subscript of the font",
        Text(
          "E = mc",
          Span("2").superscript(),
          ", H",
          Span("2").subscript(),
          "O",
        ).size(20),
      ),
      item(
        "and made smaller",
        Text(
          "21",
          Span("ère").superscript(),
          " x",
          Span("ñ+1").subscript(),
          " ភាសា",
          Span("ខ្មែរ").superscript(),
        )
          .font("GeistMono", "NotoSansKhmer")
          .size(20),
      ),
    ),
    section(
      "Boxes",
      ...(["baseline", "middle", "top", "bottom"] as const).map((align) =>
        item(
          align,
          Text(
            "Text ",
            photo(14).verticalAlign(align),
            " and ",
            photo(34).verticalAlign(align),
            " after",
          )
            .size(20)
            .bg("#f1f5f9"),
        ),
      ),
      item(
        "badges and icons",
        Text(
          "Build ",
          pill("passed", "seagreen"),
          " on ",
          Path("M0 0L10 5L0 10Z").size(10).fill("royalblue"),
          " main, ",
          dot("crimson"),
          " 2 warnings, ",
          dot("gold"),
          " 14 notes and one more ",
          pill("new", "slateblue"),
        )
          .lineHeight(1.6)
          .align("justify")
          .width(300),
      ),
      item(
        "right to left",
        Text("שלום ", dot("crimson"), " עולם ", pill("abc", "teal"), " סוף")
          .font("NotoSansHebrew", "GoogleSans")
          .direction("rtl"),
      ),
      item(
        "ellipsis",
        Text("One ", dot("teal"), " two ", dot("gold"), " three four five")
          .textWrap("nowrap")
          .textOverflow("ellipsis")
          .width(150),
      ),
      item(
        "turned",
        Text("Up ", dot("teal"), " wards").orientation(270).size(14),
      ),
    ),
  )
    .gap(30)
    .padding(30)
    .bg("white"),
)
  .font("GoogleSans")
  .size(16);

await writeCanvasToFile(root, import.meta.url);
