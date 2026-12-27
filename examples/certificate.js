/** A certificate on A4 landscape, drawn once for each person. */
import { Column, createSone, Path, Row, Text, TextDefault } from "sone";
import { fonts, save } from "./fixtures.js";

const GOLD = "linear-gradient(90deg, #8a6414, #e0b84c, #8a6414)";
const BROWN = "#5b4310";

/** A star with this many points. */
function star(points, outer, inner) {
  const corners = Array.from({ length: points * 2 }, (_, i) => {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = (Math.PI * i) / points;
    return [
      outer + radius * Math.sin(angle),
      outer - radius * Math.cos(angle),
    ].map((n) => n.toFixed(2));
  });
  return `M${corners.map((corner) => corner.join(" ")).join("L")}Z`;
}

const seal = Column(
  Path(star(24, 46, 40)).fill("linear-gradient(135deg, #f3d57a, #b8860b)"),
  Path(star(5, 20, 8))
    .fill("white")
    .position("absolute")
    .left(26)
    .top(28),
);

const signature = (name, role) =>
  Column(
    Text(name).size(15).weight(600),
    Column().height(1).width(190).bg(BROWN),
    Text(role).size(11).color("#7c6a3f"),
  )
    .gap(6)
    .alignItems("center");

const certificate = ({ name, course, date }) =>
  TextDefault(
    Column(
      Column(
        Text("វិញ្ញាបនបត្រ").font("Moul").size(34).color(GOLD),
        Text("Certificate of completion")
          .size(15)
          .letterSpacing("0.2em")
          .textTransform("uppercase"),
        Text("This is to certify that").size(14).marginTop(14),
        Text(name)
          .size(50)
          .weight("bold")
          .color(GOLD)
          // A long name becomes smaller instead of two lines.
          .textWrap("nowrap")
          .autofit()
          .maxSize(50)
          .width(780)
          .height(66)
          .align("center"),
        Text("has completed the course").size(14),
        Text(course).size(22).weight(600).textWrap("balance").align("center"),
        Row(signature("Sophea Meas", "Teacher"), seal, signature(date, "Date"))
          .gap(70)
          .alignItems("center")
          .marginTop(22),
      )
        .flex(1)
        .gap(12)
        .alignItems("center")
        .justifyContent("center")
        .borderWidth(2)
        .borderColor("#c9a13b")
        .rounded(26)
        .corner("cut"),
    )
      .size("297mm", "210mm")
      .padding("12mm")
      .bg("radial-gradient(circle, #fffdf6, #f7ecd0)"),
  )
    .font("Google Sans", "Khmer")
    .color(BROWN);

const sone = await createSone({ fonts });

for (const [file, name] of [
  ["certificate-1", "Bopha Chan"],
  ["certificate-2", "Ratanak Visal Sovannarith Keo"],
]) {
  const node = certificate({
    name,
    course: "Designing documents with code",
    date: "27 December 2026",
  });
  const title = `Certificate for ${name}`;
  await save(`${file}.pdf`, await sone(node).pdf({ title, lang: "en" }));
  if (file === "certificate-1") {
    await save(`${file}.png`, await sone(node).png());
  }
}
