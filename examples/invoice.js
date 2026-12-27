/** An invoice in Khmer and English, as an A4 PDF. */
import {
  Column,
  createSone,
  Link,
  Photo,
  Row,
  Span,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "sone";
import { qrcode } from "sone/qrcode";
import { fonts, logo, save } from "./fixtures.js";

const INK = "#1a1a2e";
const GRAY = "#6b7280";
const LINE = "#e5e7eb";

const items = [
  { km: "រចនាប័ទ្មក្រាហ្វិក", en: "Graphic design", count: 3, price: 150 },
  { km: "អភិវឌ្ឍន៍គេហទំព័រ", en: "Web development", count: 1, price: 800 },
  { km: "ការថែទាំប្រព័ន្ធ", en: "System maintenance", count: 2, price: 120 },
  { km: "ការបណ្តុះបណ្តាល", en: "Staff training", count: 4, price: 90 },
];
const subtotal = items.reduce((sum, item) => sum + item.count * item.price, 0);
const tax = subtotal * 0.1;
const money = (amount) => `$${amount.toFixed(2)}`;

const label = (text) => Text(text).size(10).color(GRAY);
const number = (text) => Text(text).align("right").tabularNums();

const header = Row(
  Photo(logo).size(44).alt("Sone Corp"),
  Column(
    Text("Sone Corp").size(18).weight("bold"),
    Text("ក្រុមហ៊ុន សូន").size(11).color(GRAY),
  ).gap(2),
  Column(
    Text("វិក្កយបត្រ").size(22).weight("bold").color(INK).heading(1),
    label("INVOICE"),
    Text("លេខ ", Span("INV-2026-0041").weight("bold")).size(11),
  )
    .gap(4)
    .flex(1)
    .alignItems("flex-end"),
)
  .gap(12)
  .alignItems("center")
  .paddingBottom(20)
  .borderWidth(0, 0, 1, 0)
  .borderColor(LINE);

const parties = Row(
  Column(
    label("វិក្កយបត្រចេញដល់ / BILL TO"),
    Text("លោក ចន្ទ សុភក្ត"),
    Text("Chan Sopheaktra"),
    Text("123 ផ្លូវមន្ត្រី, សង្កាត់ទន្លេបាសាក់"),
    Text(Link("sopheaktra@example.com", "mailto:sopheaktra@example.com")),
  )
    .gap(5)
    .flex(1),
  Column(
    label("ព័ត៌មានបង់ប្រាក់ / PAYMENT"),
    Text("ថ្ងៃផុតកំណត់៖ 06 ឧសភា 2026"),
    Text("ស្ថានភាព៖ ", Span("UNPAID").color("#dc2626").weight("bold")),
  ).gap(5),
).gap(40);

const heading = TableRow(
  TextDefault(
    TableCell(Text("ការពិពណ៌នា\nDESCRIPTION")).width(358).header(),
    TableCell(Text("ចំនួន\nQTY").align("right")).width(100).header(),
    TableCell(Text("តម្លៃ\nUNIT").align("right")).width(118).header(),
    TableCell(Text("សរុប\nAMOUNT").align("right")).width(118).header(),
  )
    .color("white")
    .size(11)
    .weight("bold"),
).bg(INK);

const table = Table(
  heading,
  ...items.map(({ km, en, count, price }, index) =>
    TableRow(
      TableCell(
        Column(Text(km).weight(500), Text(en).size(10).color(GRAY)).gap(3),
      ),
      TableCell(number(`${count}`)),
      TableCell(number(money(price))),
      TableCell(number(money(count * price)).weight("bold")),
    ).bg(index % 2 === 0 ? "white" : "#f9fafb"),
  ),
)
  .cellSpacing(14, 10)
  .borderWidth(1)
  .borderColor(LINE);

const total = (name, amount) =>
  Row(Text(name).color(GRAY), number(money(amount)).weight("bold"))
    .justifyContent("space-between")
    .gap(24);

const totals = Row(
  Column(
    Photo(qrcode("https://example.com/pay/INV-2026-0041"))
      .size(84)
      .alt("QR code to pay"),
    label("Scan to pay"),
  )
    .gap(4)
    .alignItems("center"),
  Column(
    total("សរុបរង / Subtotal", subtotal),
    total("ពន្ធ / VAT 10%", tax),
    Row(
      Text("សរុបទាំងអស់ / Total").size(14).weight("bold"),
      number(money(subtotal + tax))
        .size(16)
        .weight("bold"),
    )
      .justifyContent("space-between")
      .paddingTop(10)
      .borderWidth(1, 0, 0, 0)
      .borderColor(LINE),
  )
    .gap(10)
    .width(300),
).justifyContent("space-between");

const note = Text(
  "សូមអរគុណចំពោះការទុកចិត្ត។ Thank you for your business. Payment is due within 30 days of the invoice date.",
)
  .size(11)
  .color(GRAY)
  .lineHeight(1.6);

const invoice = TextDefault(
  Column(header, parties, table, totals, note).gap(28).bg("white"),
)
  .font("Google Sans", "Khmer")
  .size(12)
  .color("#111111");

const sone = await createSone({ fonts });
const output = sone(invoice, { page: "A4", margin: 50, background: "white" });

await save(
  "invoice.pdf",
  await output.pdf({
    title: "Invoice INV-2026-0041",
    lang: "km",
    tagged: true,
  }),
);
await save("invoice.png", await output.png());
