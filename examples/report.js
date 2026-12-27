/** A report of several pages, with bookmarks, links, a chart and page numbers. */
import {
  Column,
  createSone,
  Grid,
  Link,
  PageBreak,
  Path,
  Photo,
  Row,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "sone";
import { fonts, logo, save } from "./fixtures.js";

const INK = "#1a1a2e";
const BLUE = "#2563eb";
const GRAY = "#6b7280";
const LINE = "#e5e7eb";

const months = [
  ["January", 12400, 8200],
  ["February", 15800, 9400],
  ["March", 13200, 7600],
  ["April", 17900, 9900],
  ["May", 19300, 10400],
  ["June", 22100, 11200],
];
const sum = (column) => months.reduce((sum, row) => sum + row[column], 0);
const money = (amount) => `$${amount.toLocaleString("en-US")}`;

const title = (text, name) =>
  Text(text).size(20).weight("bold").color(INK).heading(2).anchor(name);
const body = (text) => Text(text).lineHeight(1.65).textWrap("pretty");

const cover = Column(
  Photo(logo).size(56).alt("Sone Corp"),
  Text("Half-year report").size(44).weight("bold").color(INK).heading(1),
  Text("របាយការណ៍ពាក់កណ្តាលឆ្នាំ ២០២៦").size(20).color(GRAY),
).gap(12);

const contents = Column(
  ...[
    ["Summary", "summary"],
    ["Income by month", "income"],
    ["What comes next", "next"],
  ].map(([text, name], index) =>
    Row(
      Text(`${index + 1}`)
        .color(GRAY)
        .width(20),
      Text(Link(text, `#${name}`).color(BLUE)),
    ),
  ),
).gap(6);

const card = (name, amount, change) =>
  Column(
    Text(name).size(11).color(GRAY),
    Text(money(amount)).size(26).weight("bold").color(INK),
    Text(change).size(11).weight(600).color("#15803d"),
  )
    .gap(4)
    .padding(16)
    .rounded(10)
    .bg("#f3f6fc");

const cards = Grid(
  card("Income", sum(1), "+18% on last year"),
  card("Costs", sum(2), "−5% on last year"),
  card("Profit", sum(1) - sum(2), "+32% on last year"),
)
  .columns("repeat(3, 1fr)")
  .gap(14);

/** Bars, each as high as its share of the largest. */
const chart = Row(
  ...months.map(([month, income]) =>
    Column(
      Text(`${(income / 1000).toFixed(1)}k`)
        .size(10)
        .color(GRAY),
      Column()
        .height((income / 22100) * 130)
        .width("100%")
        .rounded(5, 5, 0, 0)
        .bg("linear-gradient(#60a5fa, #2563eb)"),
      Text(month.slice(0, 3)).size(10),
    )
      .gap(5)
      .flex(1)
      .alignItems("center"),
  ),
)
  .gap(18)
  .alignItems("flex-end")
  .pageBreak("avoid")
  .alt("Income grew from 12,400 dollars in January to 22,100 in June.");

const cell = (text) => TableCell(Text(text).align("right").tabularNums());
const table = Table(
  TableRow(
    TextDefault(
      TableCell(Text("Month")).width(196).header(),
      cell("Income").width(166).header(),
      cell("Costs").width(166).header(),
      cell("Profit").width(166).header(),
    ).weight("bold"),
  ).bg("#eef2fb"),
  ...months.map(([month, income, costs]) =>
    TableRow(
      TableCell(Text(month)),
      cell(money(income)),
      cell(money(costs)),
      cell(money(income - costs)),
    ),
  ),
)
  .cellSpacing(12, 8)
  .borderWidth(1)
  .borderColor(LINE);

const article = `Orders grew in every month but March, when two suppliers were closed for repairs. Most new customers came through people who had bought from us before, so we spent less on advertising than planned.

The new workshop in Battambang opened in April. It makes a third of all orders by now, and has cut the time for deliveries in the north from nine days to four.

Costs went down although we hired seven people. The main reasons are cheaper transport and a printer that needs half as much ink.`;

const report = TextDefault(
  Column(
    cover,
    contents,
    title("Summary", "summary"),
    cards,
    // Text goes on from the end of one column to the top of the next.
    Column(body(article).paragraphSpacing(8))
      .columnCount(2)
      .columnGap(28),
    PageBreak(),
    title("Income by month", "income"),
    chart,
    table,
    title("What comes next", "next"),
    body(
      "In the second half of the year we want to reach five more provinces and hire ten people. Our prices stay the same until December.",
    ),
    Row(
      Path("M4 12l5 5L20 6").stroke("#15803d").strokeWidth(3),
      Text("Approved by the board on 12 July 2026").flex(1),
    )
      .gap(12)
      .padding(14)
      .rounded(10)
      .bg("#f0fdf4")
      .alignItems("center"),
  ).gap(24),
)
  .font("Google Sans", "Khmer")
  .size(12.5)
  .color("#1f2937");

const footer = ({ pageNumber, totalPages }) =>
  TextDefault(
    // Headers and footers are as wide as the page, without its margins.
    Column(
      Row(
        Text("Sone Corp · Half-year report 2026"),
        Text(`${pageNumber} / ${totalPages}`),
      )
        .justifyContent("space-between")
        .paddingTop(10)
        .borderWidth(1, 0, 0, 0)
        .borderColor(LINE),
    ).padding(0, 50, 24),
  )
    .font("Google Sans")
    .size(10)
    .color(GRAY);

const sone = await createSone({ fonts });
const output = sone(report, {
  page: "A4",
  margin: 50,
  background: "white",
  footer,
});
await save(
  "report.pdf",
  await output.pdf({
    title: "Half-year report 2026",
    lang: "en",
    bookmarks: true,
  }),
);

// Each page can be an image too.
const pages = await output.pages();
for (const [index, page] of pages.entries()) {
  await save(`report-${index + 1}.png`, await page.toBufferAsync("png"));
  page.delete();
}
