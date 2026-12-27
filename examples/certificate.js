/** A certificate on A4 landscape, drawn once for each person. */
import { Column, createSone, Path, Row, Text, TextDefault } from "sone";
import { fonts, save } from "./fixtures.js";

const GREEN = "#0b4a3f";
const PAPER = "#f6f3e8";

/** Fine lines that cross each other in a ring, as on banknotes. */
function rosette(radius, { lines = 30, waves = 12, depth = 0.3 } = {}) {
  const paths = [];
  for (let line = 0; line < lines; line++) {
    const shift = (line / lines) * Math.PI * 2;
    const points = [];
    for (let step = 0; step < 720; step++) {
      const angle = (step / 720) * Math.PI * 2;
      const wave = Math.sin(waves * angle + shift) * Math.cos(3 * angle);
      const r = radius * (1 - depth + depth * wave);
      points.push(
        `${(radius + r * Math.cos(angle)).toFixed(1)} ${(radius + r * Math.sin(angle)).toFixed(1)}`,
      );
    }
    paths.push(`M${points.join("L")}Z`);
  }
  return Path(paths.join("")).stroke(GREEN).strokeWidth(0.7).fill("none");
}

const signature = (name, role) =>
  Column(Text(name).size(17).weight(600), Text(role).size(14))
    .gap(4)
    .width(210)
    .paddingTop(12)
    .borderWidth(1.5, 0, 0, 0)
    .borderColor(GREEN);

const certificate = ({ name, course, date }) =>
  TextDefault(
    Column(
      rosette(430).position("absolute").right(-390).top(-33),
      Text("វិញ្ញាបនបត្រ").font("Moul").size(54).lineHeight(1.6),
      Text("Certificate of completion").size(22),
      Column(
        Text(name)
          .size(84)
          .weight(600)
          .letterSpacing("-0.03em")
          // A long name becomes smaller instead of two lines.
          .textWrap("nowrap")
          .autofit()
          .maxSize(84)
          .width(560)
          .height(104),
        Text("has completed the course").size(22),
        Text(course).size(22).weight(600),
      )
        .gap(6)
        .flex(1)
        .justifyContent("center"),
      Row(signature("Sophea Meas", "Teacher"), signature(date, "Date")).gap(36),
    )
      .size("297mm", "210mm")
      .padding("17mm")
      .bg(PAPER),
  )
    .font("Google Sans", "Khmer")
    .color(GREEN);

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
