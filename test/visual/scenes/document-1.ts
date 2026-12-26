/** Links, tags and bookmarks, which only PDF has, and links in SVG. */
import {
  Column,
  Link,
  List,
  ListItem,
  Path,
  Photo,
  Row,
  type SonePageInfo,
  sone,
  Table,
  TableCell,
  TableRow,
  Text,
  TextDefault,
} from "../../../src/index.ts";
import { relative, save } from "../utils.ts";

const heading = (text: string, level: 1 | 2 | 3) =>
  Text(text)
    .heading(level)
    .size(30 - level * 5)
    .weight(700)
    .marginTop(12);

const link = (text: string, url: string) =>
  Link(text, url).color("#1d4ed8").underline();

const root = () =>
  TextDefault(
    Column(
      heading("Annual report", 1),
      Text(
        "Read ",
        link("the documentation, which goes over two lines", "https://a.com"),
        ", write to ",
        link("us", "mailto:me@a.com"),
        " or skip to ",
        link("the prices", "#prices"),
        ".",
      ),
      Photo(relative("../fixtures/images/kouprey.jpg"))
        .size(150, 100)
        .scaleType("cover")
        .alt("A kouprey, a wild ox"),
      Row(
        Photo(relative("../fixtures/images/check.svg")).size(16).alt("Done"),
        Text("An SVG that stays sharp: "),
        Photo(relative("../fixtures/images/cambodia.svg"))
          .size(48)
          .alt("The flag of Cambodia"),
      )
        .gap(8)
        .alignItems("center"),
      heading("Languages", 2),
      List(
        ListItem(Text("Office, fluffy, affine")),
        ListItem(Text("ព្រះរាជាណាចក្រកម្ពុជា").font("NotoSansKhmer")),
        ListItem(
          Text("مرحبا بالعالم").font("NotoSansArabic").direction("rtl"),
          List(ListItem(Text("שלום עולם").font("NotoSansHebrew"))),
        ),
      ).listStyle("decimal"),
      heading("Prices", 2).anchor("prices"),
      Table(
        TableRow(
          TableCell(Text("Item")).header(),
          TableCell(Text("Price")).header().colspan(2),
        ),
        ...["Tea", "Coffee", "Juice", "Water"].map((name, index) =>
          TableRow(
            TableCell(Text(name)).header("row"),
            TableCell(Text(`$${index + 2}`)),
            TableCell(index % 2 ? Text("new") : null),
          ),
        ),
      ).cellSpacing(8),
      heading("The end", 3),
      Column(Text("The whole box is a link").color("white"))
        .bg("linear-gradient(90deg, #1d4ed8, #7c3aed)")
        .padding(10)
        .rounded(8)
        .link("https://a.com/box"),
      Path("M0 0H300").stroke("#cbd5e1").strokeWidth(1),
      Text("Letters ", link("fade", "https://a.com/fade"))
        .size(24)
        .color("linear-gradient(90deg, red, blue)")
        .opacity(0.6),
    ).gap(10),
  ).size(14);

const band = (name: string) => (page: SonePageInfo) =>
  Text(
    `${name} ${page.pageNumber}/${page.totalPages}, `,
    link("top", "#prices"),
  )
    .size(10)
    .padding(8, 20);

await save(
  "document-1.pdf",
  await sone(root(), {
    width: 400,
    pageHeight: 480,
    margin: 20,
    background: "white",
    header: band("Header"),
    footer: band("Footer"),
  }).pdf({
    title: "Annual report",
    author: "Sone",
    lang: "en",
    created: new Date("2026-01-02T03:04:05Z"),
    bookmarks: true,
    pdfA: true,
  }),
);
await save("document-1.svg", await sone(root(), { width: 400 }).svg());
