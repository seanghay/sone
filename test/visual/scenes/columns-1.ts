// A newspaper: text, boxes, a table and photos that go on from column to column.
import {
  Column,
  Photo,
  Row,
  Span,
  sone,
  Table,
  TableCell,
  TableRow,
  Text,
} from "../../../src/index.ts";
import { relative, save } from "../utils.ts";

const photo = relative("../fixtures/images/kouprey.jpg");
const body = (text: string) =>
  Text(text).size(12).lineHeight(1.5).align("justify").color("#1e293b");
const heading = (text: string) => Text(text).size(17).weight("bold");

const river =
  "The Mekong turns around every year. When the rains come, the water of the river is higher than that of the lake, and the Tonle Sap flows back to where it came from. The lake grows to five times its size, and fish swim between the trees of the forest around it. In November the water turns once more, and people celebrate with three days of boat races.";
const forest =
  "Few have seen a kouprey. The wild ox of the north was only described in 1937, and nobody has photographed a living one since 1969. Those who look for it today find its relatives, the banteng and the gaur, which graze at night in the open forest.";

const facts = Column(
  Text("Good to know").size(14).weight("bold").color("#7c2d12"),
  body(
    "The lake is less than two metres deep in April. By October it can be nine, and houses that stood on dry land are reached by boat. Some villages float, and move with the water all year round.",
  ),
  body("Its fish feed most of the country."),
)
  .gap(6)
  .padding(12)
  .bg("linear-gradient(to bottom, #ffedd5, #fdba74)")
  .borderWidth(2)
  .borderColor("#ea580c")
  .rounded(10);

const levels = Table(
  ...[
    ["Month", "Depth"],
    ["January", "4 m"],
    ["April", "1 m"],
    ["July", "4 m"],
    ["October", "9 m"],
  ].map(([month, depth]) =>
    TableRow(
      TableCell(Text(month).size(12)).padding(5),
      TableCell(Text(depth).size(12)).padding(5),
    ),
  ),
)
  .borderWidth(1)
  .borderColor("#94a3b8")
  .alignSelf("flex-start");

const root = Column(
  Row(
    Text("The Lake Times").size(34).weight("bold"),
    Text("Three columns, balanced").size(12).color("#64748b"),
  )
    .justifyContent("space-between")
    .alignItems("baseline"),
  Column(
    heading("A river that turns around"),
    body(river),
    facts,
    Photo(photo).width("100%").height(110).scaleType("cover").rounded(6),
    heading("The ox nobody sees"),
    body(forest),
    body(river),
    levels,
    Text("Written for ", Span("columns-1").weight("bold"), ".").size(12),
  )
    .columnCount(3)
    .columnGap(24)
    .rowGap(12),
)
  .gap(16)
  .padding(32)
  .width(860)
  .bg("white");

await save("columns-1.jpg", await sone(root).jpg());
