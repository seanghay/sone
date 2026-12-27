/** An invoice in Khmer and English, as an A4 PDF. */
import {
  Column,
  createSone,
  Grid,
  Link,
  Photo,
  Row,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "sone";
import { qrcode } from "sone/qrcode";
import { fonts, logo, save } from "./fixtures.js";

const INK = "#111111";
const GRAY = "#77756f";
const LINE = "#d9d7d1";
const MARGIN = 56;

const items = [
  { km: "រចនាប័ទ្មក្រាហ្វិក", en: "Graphic design", count: 3, price: 150 },
  { km: "អភិវឌ្ឍន៍គេហទំព័រ", en: "Web development", count: 1, price: 800 },
  { km: "ការថែទាំប្រព័ន្ធ", en: "System maintenance", count: 2, price: 120 },
  { km: "ការបណ្តុះបណ្តាល", en: "Staff training", count: 4, price: 90 },
  { km: "ការបកប្រែ", en: "Translation", count: 6, price: 45 },
];
const subtotal = items.reduce((sum, item) => sum + item.count * item.price, 0);
const tax = subtotal * 0.1;
const money = (amount) =>
  amount.toLocaleString("en-US", { style: "currency", currency: "USD" });

const label = (km, en) => Text(`${km}  ${en}`).size(10.5).color(GRAY);
const number = (text) => Text(text).align("right").tabularNums();

const header = Column(
  Row(
    Photo(logo).height(30).alt("Sone Corp"),
    Text("Sone Corp").size(17).weight(600).flex(1),
    Text("INV-2026-0041").size(17).tabularNums(),
  )
    .gap(10)
    .alignItems("center"),
  Text("វិក្កយបត្រ").size(66).weight(700).lineHeight(1.5).heading(1),
  Text("Invoice").size(66).weight(500).lineHeight(1).letterSpacing("-0.03em"),
).gap(10);

const fact = (km, en, ...lines) =>
  Column(label(km, en), Column(...lines).gap(4)).gap(8);

const facts = Grid(
  fact(
    "ចេញដល់",
    "Bill to",
    Text("លោក ចន្ទ សុភក្ត  Chan Sopheaktra").weight(600),
    Text("123 ផ្លូវមន្ត្រី, សង្កាត់ទន្លេបាសាក់"),
    Text(Link("sopheaktra@example.com", "mailto:sopheaktra@example.com")),
  ),
  fact("កាលបរិច្ឆេទ", "Date", Text("06 មេសា 2026").weight(600)),
  fact("ផុតកំណត់", "Due", Text("06 ឧសភា 2026").weight(600)),
)
  .columns("1fr 150px 130px")
  .gap(20)
  .paddingTop(14)
  .borderWidth(2, 0, 0, 0)
  .borderColor(INK);

/** Widths of the columns. Together they are A4 without its margins. */
const widths = [352, 80, 120, 130];
const row = (cells, line) =>
  TableRow(
    ...cells.map((cell, i) =>
      TableCell(cell)
        .width(widths[i])
        .padding(13, 0)
        .borderWidth(0, 0, 1, 0)
        .borderColor(line),
    ),
  );

const table = Table(
  row(
    [
      label("ការពិពណ៌នា", "Description"),
      label("ចំនួន", "Qty").align("right"),
      label("តម្លៃ", "Unit").align("right"),
      label("សរុប", "Amount").align("right"),
    ],
    INK,
  ),
  ...items.map(({ km, en, count, price }) =>
    row(
      [
        Row(Text(km).size(14).width(170), Text(en).size(14).color(GRAY)),
        number(`${count}`).size(14),
        number(money(price)).size(14),
        number(money(count * price)).size(14),
      ],
      LINE,
    ),
  ),
  // Without this, a table has thin lines between all its cells.
).borderWidth(0);

const total = (km, en, amount) =>
  Row(label(km, en).size(12), number(money(amount)).size(14)).justifyContent(
    "space-between",
  );

const payment = Row(
  Row(
    Photo(qrcode("https://example.com/pay/INV-2026-0041"))
      .size(118)
      .alt("QR code to pay"),
    Column(Text("ស្កេនដើម្បីបង់ប្រាក់").weight(600), Text("Scan to pay").weight(600))
      .gap(4)
      .justifyContent("flex-end"),
  ).gap(16),
  Column(
    total("សរុបរង", "Subtotal", subtotal),
    total("ពន្ធ", "VAT 10%", tax),
    Column(
      label("សរុបទាំងអស់", "Total").size(12),
      number(money(subtotal + tax))
        .size(44)
        .weight(600)
        .lineHeight(1.1)
        .letterSpacing("-0.03em"),
    )
      .gap(2)
      .paddingTop(12)
      .marginTop(4)
      .borderWidth(2, 0, 0, 0)
      .borderColor(INK),
  )
    .gap(8)
    .width(250),
)
  .justifyContent("space-between")
  .alignItems("flex-end")
  .pageBreak("avoid");

const style = (node) =>
  TextDefault(node).font("Google Sans", "Khmer").size(13).color(INK);

const footer = style(
  Row(
    Text("សូមអរគុណ  Thank you"),
    Text("Payment is due within 30 days of the invoice date."),
  )
    .justifyContent("space-between")
    .padding(0, MARGIN, 40),
);

const sone = await createSone({ fonts });
const output = sone(style(Column(header, facts, table, payment).gap(44)), {
  page: "A4",
  margin: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 20 },
  background: "white",
  footer,
});

await save(
  "invoice.pdf",
  await output.pdf({
    title: "Invoice INV-2026-0041",
    lang: "km",
    tagged: true,
  }),
);

// Pages as images have the margins and the footer too. `.png()` leaves them out.
const [page] = await output.pages();
await save("invoice.png", await page.toBufferAsync("png"));
page.delete();
