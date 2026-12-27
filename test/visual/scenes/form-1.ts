// A form laid out in points: text placed by its baseline on ruled lines, Khmer
// digits from another font, justified Khmer, and names that stay whole.
import { Column, Font, Row, Span, sone, Text } from "../../../src/index.ts";
import { relative, save } from "../utils.ts";

const font = (file: string) => relative(`../fixtures/fonts/${file}`);
await Font.load("Form", [
  font("NotoSansKhmer.ttf"),
  { src: font("Moul-Regular.ttf"), unicodeRange: "U+17E0-17E9" },
]);

const INK = "#1f2937";
const BLUE = "#1d4ed8";

const at = (x: number, y: number, text: ReturnType<typeof Text>) =>
  text.position("absolute").left(x).baseline(y);
const rule = (x: number, y: number, width: number) =>
  Column()
    .position("absolute")
    .left(x)
    .top(y + 3)
    .size(width, 0.5)
    .bg("#9ca3af");

const label = (text: string) => Text(text).font("Form").size(9).color(INK);
const latin = (text: string) =>
  Text(text).font("GeistMono").size(8).color("#6b7280");
const value = (text: string) => Text(text).font("Form").size(12).color(BLUE);

const field = (y: number, km: string, en: string, text: string) => [
  at(36, y, label(km)),
  at(110, y, latin(en)),
  at(180, y, value(text)),
  rule(176, y, 208),
];

const paragraph = (text: string) =>
  Text(text).font("Form").size(10).lineHeight("17pt").color(INK);
const lake =
  "បឹងទន្លេសាបគឺជាបឹងទឹកសាបធំជាងគេនៅអាស៊ីអាគ្នេយ៍ហើយនៅរដូវវស្សាបឹងនេះរីកធំឡើងប្រាំដងត្រីជាច្រើនហែលចូលទៅក្នុងព្រៃលិចទឹក";

const box = (title: string, text: ReturnType<typeof Text>) =>
  Column(latin(title).size(7), text)
    .gap(4)
    .padding(8)
    .flex(1)
    .borderWidth(0.5)
    .borderColor("#d1d5db");

const page = Column(
  at(36, 52, Text("ពាក្យចុះឈ្មោះ").font("Moul").size(18).color(INK)),
  at(200, 52, latin("Boat race entry").size(12)),
  at(330, 52, value("លេខ ២០២៦").size(10)),
  ...field(92, "ឈ្មោះទូក", "Boat", "នាគរាជ"),
  ...field(116, "អ្នកចែវ", "Rowers", "៨០ នាក់"),
  ...field(140, "ថ្ងៃប្រណាំង", "Race day", "ថ្ងៃទី ២៤ ខែ ១១ ឆ្នាំ ២០២៦"),
  Column(
    Row(
      box("inter-word", paragraph(lake).align("justify")),
      box(
        "inter-character",
        paragraph(lake).align("justify").textJustify("inter-character"),
      ),
    ).gap(12),
    Row(
      box(
        "normal",
        paragraph("ផ្លូវព្រះស៊ីសុវត្ថិ រាជធានីភ្នំពេញ ព្រះរាជាណាចក្រកម្ពុជា").size(11),
      ),
      box(
        "keep-all",
        paragraph("ផ្លូវព្រះស៊ីសុវត្ថិ រាជធានីភ្នំពេញ ព្រះរាជាណាចក្រកម្ពុជា")
          .size(11)
          .wordBreak("keep-all"),
      ),
      box(
        "a line height of 17pt",
        Text(
          "Lines stay as far apart, with ",
          Span("ខ្មែរ").font("Form"),
          " or ",
          Span("larger").size(14),
          " letters.",
        )
          .font("GeistMono")
          .size(8)
          .lineHeight("17pt")
          .color(INK),
      ),
    ).gap(12),
  )
    .position("absolute")
    .top(166)
    .left(36)
    .width(348)
    .gap(12),
)
  .size(420, 400)
  .bg("white");

const rendering = sone(page, { unit: "pt" });
const canvas = await rendering.canvas();
await save("form-1.jpg", canvas.toBuffer("jpg", { density: 2 }));
await save("form-1.pdf", await rendering.pdf());
