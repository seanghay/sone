// Where lines end, and what becomes of spaces, as with the CSS of the same name.
import {
  Column,
  Font,
  Row,
  type SoneNode,
  Span,
  Text,
  TextDefault,
  type TextNode,
} from "../../../src/index.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

await Font.load("JP", relative("../fixtures/fonts/NotoSansJP-subset.ttf"));

const box = (name: string, text: TextNode, width = 150) =>
  Column(
    Text(name).size(9).color("#475569"),
    Column(text).width(width).bg("#e0f2fe"),
  ).gap(4);

const section = (title: string, ...children: SoneNode[]) =>
  Column(
    Text(title).size(15).weight("bold"),
    Row(...children)
      .gap(20)
      .alignItems("flex-start"),
  ).gap(10);

const LAW = "Inter\u00adnation\u00adal agree\u00adments on trade";
const KANA = "雨の日はスーパーにいった。夜はほっこりした。";
const HTML = `
  Payment is   due
  within 30 days.

  Thank you
`;

const root = TextDefault(
  Column(
    section(
      "Hyphens",
      box("soft hyphens", Text(LAW), 70),
      box("another character", Text(LAW).hyphenateCharacter("="), 70),
      box("none", Text(LAW).hyphens("none"), 70),
      box("too long", Text("a Internationalization"), 90),
      box(
        "too long, not divided",
        Text("a Internationalization").overflowWrap("normal"),
        90,
      ),
    ),
    section(
      "Words",
      box("normal", Text("បឹងទន្លេសាប នៅកណ្ដាលប្រទេសកម្ពុជា"), 150),
      box(
        "keep-all",
        Text("បឹងទន្លេសាប នៅកណ្ដាលប្រទេសកម្ពុជា").wordBreak("keep-all"),
        150,
      ),
      box("normal", Text("Serial number X4T9-22"), 110),
      box(
        "break-all",
        Text("Serial number X4T9-22").wordBreak("break-all"),
        110,
      ),
      box("anywhere", Text("Serial number X4T9-22").lineBreak("anywhere"), 110),
    ),
    section(
      "Japanese",
      box("auto", Text(KANA), 72),
      box("strict", Text(KANA).lineBreak("strict"), 72),
      box("anywhere", Text(KANA).lineBreak("anywhere"), 72),
      box("vertical", Text(KANA).writingMode("vertical-rl").height(120), 60),
    ),
    section(
      "Spaces",
      box("preserve", Text(HTML)),
      box("collapse", Text(HTML).whiteSpaceCollapse("collapse")),
      box("preserve-breaks", Text(HTML).whiteSpaceCollapse("preserve-breaks")),
      box("tabs", Text("a\tb\tc\nabc\tde\tf"), 160),
      box("tabs of 4", Text("a\tb\tc\nabc\tde\tf").tabSize(4), 160),
    ),
    section(
      "Spans",
      box(
        "a comma after one",
        Text("Sold to the ", Span("museum").weight("bold"), ", paid"),
        125,
      ),
      box(
        "a non-breaking space",
        Text("They weigh up to ", Span("90\u00a0").color("crimson"), "kg each"),
        130,
      ),
      box(
        "nowrap",
        Text(
          "In total ",
          Span("1 250 000 KHR").textWrap("nowrap").highlight("#fde68a"),
          " with tax",
        ),
        145,
      ),
      box(
        "right to left",
        Text("שלום ", Span("עולם").color("crimson"), " abc, 25 ", "ימים")
          .direction("rtl")
          .underline(),
        200,
      ),
    ),
    section(
      "The last line",
      ...(["auto", "center", "end", "justify"] as const).map((last) =>
        box(
          last,
          Text("Lines that are justified, but for the last one")
            .align("justify")
            .alignLast(last),
        ),
      ),
    ),
  )
    .gap(26)
    .padding(30)
    .bg("white"),
)
  .font("GoogleSans", "NotoSansKhmer", "NotoSansHebrew", "JP")
  .size(14)
  .lineHeight(1.4);

await writeCanvasToFile(root, import.meta.url);
