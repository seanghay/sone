/** A report of several pages, with bookmarks, links, a chart and page numbers. */
import {
  Column,
  createSone,
  Grid,
  Link,
  PageBreak,
  Row,
  Span,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "sone";
import { fonts, save } from "./fixtures.js";

const INK = "#111111";
const RED = "#e8452c";
const GRAY = "#77756f";
const LINE = "#d9d7d1";
const MARGIN = 56;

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
  Text(text).size(22).weight(600).heading(2).anchor(name);
const body = (text) => Text(text).lineHeight(1.6).textWrap("pretty");

const cover = Column(
  Row(Text("Sone Corp").weight(600), Text("January to June 2026"))
    .justifyContent("space-between")
    .paddingBottom(12)
    .borderWidth(0, 0, 2, 0)
    .borderColor(INK),
  Text("Half-year\nreport")
    .size(88)
    .weight(600)
    .lineHeight(0.98)
    .letterSpacing("-0.04em")
    .heading(1)
    .marginTop(26),
  Text("របាយការណ៍ពាក់កណ្តាលឆ្នាំ ២០២៦").size(22).weight(500).color(RED),
).gap(10);

const figure = (name, amount) =>
  Column(
    Text(name).color(GRAY),
    Text(money(amount)).size(36).weight(600).letterSpacing("-0.03em"),
  ).gap(2);

const figures = Grid(
  figure("Income", sum(1)),
  figure("Costs", sum(2)),
  figure("Profit", sum(1) - sum(2)),
)
  .columns("repeat(3, 1fr)")
  .gap(20);

const HEIGHT = 300;
const TOP = 24000;
const bar = (amount, color) =>
  Column()
    .flex(1)
    .height((amount / TOP) * HEIGHT)
    .bg(color);

/** Lines across the chart, behind the bars. */
const scale = [0, 8000, 16000, 24000].map((amount) =>
  Row(
    Text(amount === 0 ? "0" : `${amount / 1000}k`)
      .size(11)
      .color(GRAY)
      .width(30),
    Column()
      .flex(1)
      .height(1)
      .bg(amount === 0 ? INK : LINE),
  )
    .alignItems("center")
    .height(16)
    .position("absolute")
    .left(0)
    .right(0)
    .top(HEIGHT - (amount / TOP) * HEIGHT - 8),
);

const chart = Column(
  Column(
    ...scale,
    Row(
      ...months.map(([, income, costs]) =>
        Row(bar(income, RED), bar(costs, INK))
          .gap(3)
          .flex(1)
          .alignItems("flex-end"),
      ),
    )
      .gap(26)
      .height(HEIGHT)
      .paddingLeft(42)
      .alignItems("flex-end"),
  ),
  Row(...months.map(([month]) => Text(month).size(11).flex(1)))
    .gap(26)
    .paddingLeft(42),
)
  .gap(8)
  .pageBreak("avoid")
  .alt("Income grew from 12,400 dollars in January to 22,100 in June.");

const legend = Row(
  title("Income by month", "income").flex(1),
  Text(Span("■ ").color(RED), "Income"),
  Text("■ Costs"),
)
  .gap(16)
  .alignItems("flex-end");

const article = [
  "Orders grew in every month but March, when two suppliers were closed for repairs. Most new customers came through people who had bought from us before, so we spent less on advertising than planned.\n\nThe new workshop in Battambang opened in April. It makes a third of all orders by now, and has cut the time for deliveries in the north from nine days to four.\n\nCosts went down although we hired seven people. The main reasons are cheaper transport and a printer that needs half as much ink. ",
  Link("All figures are on the next page.", "#figures").color(RED),
];

const widths = [232, 150, 150, 150];
const row = (cells, line) =>
  TableRow(
    ...cells.map((text, i) =>
      TableCell(
        Text(text)
          .align(i === 0 ? "left" : "right")
          .tabularNums(),
      )
        .width(widths[i])
        .padding(11, 0)
        .borderWidth(0, 0, 1, 0)
        .borderColor(line),
    ),
  );

const table = Table(
  TextDefault(row(["Month", "Income", "Costs", "Profit"], INK)).weight(600),
  ...months.map(([month, income, costs]) =>
    row([month, money(income), money(costs), money(income - costs)], LINE),
  ),
  TextDefault(
    row(
      ["Total", money(sum(1)), money(sum(2)), money(sum(1) - sum(2))],
      "transparent",
    ),
  ).weight(600),
).borderWidth(0);

const style = (node) =>
  TextDefault(node).font("Google Sans", "Khmer").size(13).color(INK);

const report = style(
  Column(
    cover,
    figures,
    legend,
    chart,
    // Text goes on from the end of one column to the top of the next.
    Column(
      Text(...article)
        .lineHeight(1.6)
        .paragraphSpacing(8),
    )
      .columnCount(2)
      .columnGap(28),
    PageBreak(),
    title("All figures", "figures"),
    table,
    title("What comes next", "next").marginTop(20),
    body(
      "In the second half of the year we want to reach five more provinces and hire ten people. Our prices stay the same until December.",
    ),
  ).gap(26),
);

// Headers and footers are as wide as the page, without its margins.
const footer = ({ pageNumber, totalPages }) =>
  style(
    Row(Text("Half-year report 2026"), Text(`${pageNumber} / ${totalPages}`))
      .justifyContent("space-between")
      .padding(0, MARGIN, 40),
  );

const sone = await createSone({ fonts });
const output = sone(report, {
  page: "A4",
  margin: { top: MARGIN, left: MARGIN, right: MARGIN, bottom: 20 },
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
