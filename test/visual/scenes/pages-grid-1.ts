// A grid of cards over several pages. Pages end between its rows, and the
// photos, boxes and lines in the cards stay whole.
import {
  Column,
  Grid,
  Photo,
  Row,
  type SonePageInfo,
  sone,
  Text,
} from "../../../src/index.ts";
import { relative, save } from "../utils.ts";

const photo = relative("../fixtures/images/kouprey.jpg");

const names = [
  ["Kouprey", "A wild forest ox of northern Cambodia."],
  ["Banteng", "Lives in open dry forest, in small herds that graze at night."],
  ["Gaur", "The largest of the wild cattle. A bull can weigh over a tonne."],
  ["Eld's deer", "Known for its antlers, which curve like a bow."],
  [
    "Sarus crane",
    "The tallest flying bird, a visitor to the wetlands of Ang Trapaing Thmor in the dry season.",
  ],
  ["Giant ibis", "The national bird. Very few are left."],
  ["Irrawaddy dolphin", "Found in the Mekong between Kratie and the border."],
  ["Pileated gibbon", "Sings at dawn, in pairs."],
  ["Sun bear", "The smallest bear, with a pale mark on its chest."],
  [
    "Royal turtle",
    "Was thought to be gone until it was found again in the Sre Ambel river in the year 2000.",
  ],
];

const card = ([name, about]: string[], i: number) =>
  Column(
    Photo(photo)
      .width("100%")
      .height(i % 3 === 0 ? 150 : 110)
      .scaleType("cover"),
    Column(
      Text(name).size(16).weight("bold").color("#0f172a"),
      Text(about).size(12).lineHeight(1.5).color("#475569"),
    )
      .gap(4)
      .padding(12),
  )
    .bg("white")
    .borderWidth(1)
    .borderColor("#cbd5e1");

const root = Column(
  Text("Wildlife of Cambodia").size(28).weight("bold").color("#14532d"),
  Grid(...names.map(card))
    .columns("repeat(auto-fill, minmax(200px, 1fr))")
    .gap(16),
  Row(Text("Drawn with one photo for all of them.").size(11).color("#64748b"))
    .padding(14)
    .bg("#dcfce7")
    .rounded(8),
)
  .gap(16)
  .padding(24)
  .width(520)
  .bg("#f0fdf4");

const footer = ({ pageNumber, totalPages }: SonePageInfo) =>
  Row(Text(`${pageNumber} / ${totalPages}`).size(10).color("#64748b"))
    .justifyContent("center")
    .padding(8);

const pages = await sone(root, {
  pageHeight: 620,
  footer,
  background: "white",
}).pages();

for (const [i, page] of pages.entries()) {
  await save(
    `pages-grid-1-p${i + 1}.jpg`,
    page.toBuffer("jpg", { quality: 0.8 }),
  );
}
