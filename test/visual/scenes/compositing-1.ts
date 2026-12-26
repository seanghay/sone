import {
  type BlendMode,
  Column,
  Grid,
  Noise,
  Path,
  Photo,
  Row,
  type SoneNode,
  Text,
  TextDefault,
} from "../../../src/index.ts";
import { relative, writeCanvasToFile } from "../utils.ts";

const photo = () =>
  Photo(relative("../fixtures/images/kouprey.jpg")).scaleType("cover");

const item = (name: string, node: SoneNode) =>
  Column(node, Text(name).size(9).color("#475569")).gap(6);

const section = (title: string, ...children: SoneNode[]) =>
  Column(
    Text(title).size(15).weight("bold"),
    Grid(...children)
      .columns("1fr", "1fr", "1fr", "1fr", "1fr", "1fr")
      .columnGap(14)
      .rowGap(12),
  ).gap(10);

const over = (node: SoneNode) =>
  Column(node).size(125, 80).padding(12).bg(photo());

const blends: BlendMode[] = [
  "multiply",
  "screen",
  "overlay",
  "darken",
  "color-dodge",
  "color-burn",
  "soft-light",
  "difference",
  "hue",
  "saturation",
  "color",
  "luminosity",
];

const card = (color: string, left: number, top: number) =>
  Column().position("absolute").left(left).top(top).size(60, 45).bg(color);

const star = "M50 5L61 38L96 38L68 59L79 92L50 72L21 92L32 59L4 38L39 38Z";
const line = (path: ReturnType<typeof Path>) =>
  path.stroke("#0f172a").strokeWidth(3);

const root = TextDefault(
  Column(
    section(
      "Blend modes",
      ...blends.map((mode) =>
        item(
          mode,
          over(
            Column()
              .flex(1)
              .bg("linear-gradient(90deg, #f97316, #2563eb)")
              .blendMode(mode),
          ),
        ),
      ),
    ),
    section(
      "Shapes",
      ...[
        "circle(40% at 50% 50%)",
        "ellipse(50% 35% at left)",
        "inset(8px 16px round 14px)",
        "polygon(50% 0, 100% 100%, 0 100%)",
        "M0 40L40 0H125V80H0Z",
      ].map((shape) => item(shape, photo().size(125, 80).clipPath(shape))),
      item(
        "a layout",
        Column(Text("Clipped").size(26).weight("bold").color("white"))
          .size(125, 80)
          .padding(20, 10)
          .bg("#7c3aed")
          .clipPath("ellipse()"),
      ),
    ),
    section(
      "Masks",
      item(
        "linear-gradient",
        photo()
          .size(125, 80)
          .mask("linear-gradient(90deg, black, transparent)"),
      ),
      item(
        "radial-gradient",
        photo()
          .size(125, 80)
          .mask("radial-gradient(closest-side, black 60%, transparent)"),
      ),
      item(
        "luminance",
        Column()
          .size(125, 80)
          .bg("#be123c")
          .mask(photo())
          .maskMode("luminance"),
      ),
      item(
        "a repeated photo",
        Column()
          .size(125, 80)
          .bg("linear-gradient(90deg, #f97316, #2563eb)")
          .mask({
            image: Photo(relative("../fixtures/images/check.svg")),
            size: 20,
            repeat: "space",
          }),
      ),
      item(
        "text",
        Column(
          Text("Fades away at the end of the line").size(14).weight("bold"),
        )
          .size(125, 80)
          .mask("linear-gradient(black 30%, transparent 60%)"),
      ),
    ),
    section(
      "Behind the node",
      item(
        "blur(6px)",
        over(
          Column()
            .flex(1)
            .rounded(12)
            .bg("rgb(255 255 255 / 25%)")
            .backdropFilter("blur(6px)"),
        ),
      ),
      item(
        "grayscale",
        over(Column().flex(1).rounded(30).backdropFilter("grayscale(1)")),
      ),
      item(
        "invert, half",
        over(Column().flex(1).opacity(0.5).backdropFilter("invert(1)")),
      ),
      item(
        "isolate",
        over(
          Column(Column().flex(1).bg("gold").blendMode("multiply"))
            .flex(1)
            .isolate(),
        ),
      ),
      item(
        "z-index 3, 1, 2",
        Column(
          card("#ef4444", 0, 0).zIndex(3),
          card("#22c55e", 25, 15).zIndex(1),
          card("#3b82f6", 50, 30).zIndex(2),
        ).size(125, 80),
      ),
    ),
    section(
      "Noise",
      item("grain", Column().height(80).bg("#e7d8bd", Noise())),
      item(
        "strong, white",
        Column()
          .height(80)
          .bg("#1e3a8a", Noise({ color: "white", opacity: 0.6 })),
      ),
      item(
        "clouds",
        Column()
          .height(80)
          .bg(
            "#38bdf8",
            Noise({
              frequency: 0.02,
              octaves: 4,
              color: "white",
              opacity: 0.9,
            }),
          ),
      ),
      item(
        "turbulence",
        Column()
          .height(80)
          .bg(
            "#fafaf9",
            Noise({
              frequency: [0.01, 0.04],
              turbulence: true,
              opacity: 0.8,
              color: "#44403c",
            }),
          ),
      ),
      item(
        "as a mask",
        Column()
          .height(80)
          .bg("#be123c")
          .mask(Noise({ frequency: 0.3, opacity: 1 })),
      ),
    ),
    Column(
      Text("Path effects").size(15).weight("bold"),
      Row(
        line(Path(star)).fill("#fde047"),
        line(Path(star)).fill("#fde047").trim(0, 0.6),
        line(Path(star)).fill("#fde047").roundCorners(16),
        line(Path(star)).fill("#fde047").roughen(2, 6, 3),
        line(Path(star)).trim(0.1, 0.9).roundCorners(8).strokeDashArray(8, 4),
        line(Path("M0 50A50 50 0 1 1 100 50A50 50 0 1 1 0 50"))
          .strokeWidth(8)
          .strokeLineCap("round")
          .trim(0.25, 0.9),
      ).gap(40),
    ).gap(16),
  )
    .gap(24)
    .padding(28)
    .width(900)
    .bg("#f8fafc"),
).size(12);

await writeCanvasToFile(root, import.meta.url, 0.8);
