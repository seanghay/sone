import { Column, Row, sone, Text } from "../../../src/index.ts";
import { writeCanvasToFile } from "../utils.ts";

const baseProps = {
  color: "#201a17",
  font: ["GeistMono"],
  lineHeight: 1.35,
  size: 20,
} as const;

const samples = [
  {
    expectedFirstLine: "Alpha",
    label: "control-space",
    textWrap: "wrap" as const,
    text: "Alpha Beta Gamma",
    title: "Control / Greedy",
  },
  {
    expectedFirstLine: "Alpha Beta",
    label: "control-space-knuth",
    textWrap: "pretty" as const,
    text: "Alpha Beta Gamma",
    title: "Control / Knuth-Plass",
  },
  {
    expectedFirstLine: "Alpha\u2060 Beta",
    label: "joiner-before-space",
    textWrap: "wrap" as const,
    text: "Alpha\u2060 Beta Gamma",
    title: "WJ Before Space / Greedy",
  },
  {
    expectedFirstLine: "Alpha\u2060 Beta",
    label: "joiner-before-space-knuth",
    textWrap: "pretty" as const,
    text: "Alpha\u2060 Beta Gamma",
    title: "WJ Before Space / Knuth-Plass",
  },
  {
    expectedFirstLine: "Alpha \u2060Beta",
    label: "joiner-after-space",
    textWrap: "wrap" as const,
    text: "Alpha \u2060Beta Gamma",
    title: "WJ After Space / Greedy",
  },
  {
    expectedFirstLine: "Alpha \u2060Beta",
    label: "joiner-after-space-knuth",
    textWrap: "pretty" as const,
    text: "Alpha \u2060Beta Gamma",
    title: "WJ After Space / Knuth-Plass",
  },
  {
    expectedFirstLine: "Alpha \u2060 Beta",
    label: "joiner-around-space",
    textWrap: "wrap" as const,
    text: "Alpha \u2060 Beta Gamma",
    title: "WJ Around Space / Greedy",
  },
  {
    expectedFirstLine: "Alpha \u2060 Beta",
    label: "joiner-around-space-knuth",
    textWrap: "pretty" as const,
    text: "Alpha \u2060 Beta Gamma",
    title: "WJ Around Space / Knuth-Plass",
  },
  {
    expectedFirstLine: "Alpha\u00a0Beta",
    label: "nbsp",
    textWrap: "wrap" as const,
    text: "Alpha\u00a0Beta Gamma",
    title: "NBSP / Greedy",
  },
  {
    expectedFirstLine: "Alpha\u00a0Beta",
    label: "nbsp-knuth",
    textWrap: "pretty" as const,
    text: "Alpha\u00a0Beta Gamma",
    title: "NBSP / Knuth-Plass",
  },
  {
    expectedFirstLine: "Alpha \u00a0Beta",
    label: "nbsp-after-space",
    textWrap: "wrap" as const,
    text: "Alpha \u00a0Beta Gamma",
    title: "NBSP After Space / Greedy",
  },
  {
    expectedFirstLine: "Alpha \u00a0Beta",
    label: "nbsp-after-space-knuth",
    textWrap: "pretty" as const,
    text: "Alpha \u00a0Beta Gamma",
    title: "NBSP After Space / Knuth-Plass",
  },
];

/** Unwrapped width of a line in the sample's own style. */
async function measure(text: string): Promise<number> {
  const node = Text(text)
    .font(...(baseProps.font as unknown as string[]))
    .size(baseProps.size)
    .textWrap("nowrap");
  return (await sone(node).canvas()).width;
}

const card = async ({
  expectedFirstLine,
  label,
  textWrap,
  text,
  title,
}: (typeof samples)[number]) => {
  const width = (await measure(expectedFirstLine)) + 1;

  return Column(
    Text(title).font("GeistMono").size(16).weight("bold").color("#6d4c41"),
    Text(label).font("GeistMono").size(12).color("#8b6b5a"),
    Text(text)
      .font(...(baseProps.font as unknown as string[]))
      .size(baseProps.size)
      .lineHeight(baseProps.lineHeight)
      .width(width)
      .textWrap(textWrap)
      .color(baseProps.color),
  )
    .gap(10)
    .width(width + 40)
    .padding(20)
    .bg("white")
    .borderColor("#d7c4b6")
    .borderWidth(2)
    .rounded(24)
    .tag(label);
};

const root = Column(
  Text("Glue character regression board")
    .font("GeistMono")
    .size(30)
    .weight("bold")
    .color("#2f241f"),
  Text(
    "The control cards wrap at normal spaces. The word-joiner and NBSP cards should keep the glued span on the first line and push only Gamma to the second line.",
  )
    .font("GeistMono")
    .size(16)
    .maxWidth(900)
    .lineHeight(1.4)
    .color("#6d4c41"),
  Row(...(await Promise.all(samples.map(card))))
    .gap(24)
    .wrap("wrap"),
)
  .gap(24)
  .padding(40)
  .bg("#f5eee6");

await writeCanvasToFile(root, import.meta.url);
