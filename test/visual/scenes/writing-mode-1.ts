// Vertical Japanese, Chinese and Mongolian, with what can be in a line.
import {
  Column,
  Font,
  Photo,
  Row,
  Span,
  sone,
  Text,
} from "../../../src/index.ts";
import { relative, save, writeCanvasToFile } from "../utils.ts";

const font = (name: string) => relative(`../fixtures/fonts/${name}`);
await Font.load("JP", font("NotoSansJP-subset.ttf"));
await Font.load("Mongolian", font("NotoSansMongolian-subset.ttf"));

const photo = relative("../fixtures/images/kouprey.jpg");
const spring =
  "春はあけぼの。やうやう白くなりゆく山ぎは、少しあかりて、紫だちたる雲の細くたなびきたる。\n夏は夜。月のころはさらなり、闇もなほ、螢の多く飛びちがひたる。また、ただ一つ二つなど、ほのかにうち光りて行くもをかし。雨など降るもをかし。";

const text = (...children: Parameters<typeof Text>) =>
  Text(...children)
    .font("JP", "GoogleSans")
    .size(16)
    .lineHeight(1.75)
    .color("#1e293b")
    .writingMode("vertical-rl");
/** Two digits next to each other in a vertical line. */
const digits = (value: string) => Text(value).font("JP").size(15);

const root = Column(
  Row(
    text("枕草子").size(34).lineHeight(1.3).letterSpacing(6).color("#7c2d12"),
    text("清少納言").size(14).alignSelf("flex-end"),
    text(
      Photo(photo)
        .size(90, 120)
        .scaleType("cover")
        .rounded(6)
        .float("right")
        .margin(12, 0, 0, 10),
      spring,
    )
      .height(300)
      .indent(16)
      .align("justify"),
  )
    .flexDirection("row-reverse")
    .gap(20),
  Row(
    text(
      "文字に",
      Span("下線").underline().underlineColor("#dc2626"),
      "、",
      Span("上線").overline(),
      "、",
      Span("取消").lineThrough(2),
      "、",
      Span("強調").highlight("#fde68a").weight("bold"),
      "、",
      Span("大").size(28),
      Span("小").size(10),
      "、x",
      Span("2").superscript(),
      "、",
      Span("影").dropShadow("3px 3px 0 #93c5fd"),
      "、",
      Span("春夏").color("linear-gradient(90deg, #db2777, #2563eb)"),
      "、",
      Photo(photo).size(26).scaleType("cover").rounded(13),
      "（水牛）。令和",
      digits("08"),
      "年",
      digits("12"),
      "月",
      digits("27"),
      "日、Sone 2.0は「スーパー…」！",
    )
      .height(230)
      .lineBreak("strict")
      .padding(14)
      .bg("#f8fafc")
      .rounded(8),
    text(
      Span("靜夜思").size(20).weight("bold"),
      "　李白\n床前明月光，\n疑是地上霜。\n舉頭望明月，\n低頭思故郷。",
    )
      .letterSpacing(4)
      .padding(14)
      .bg("#fef3c7")
      .rounded(8),
    text("お品書き\nお刺身\t900円\n天ぷら\t1200円\n温かいそば\t800円")
      .tabStops(130)
      .tabLeader(".")
      .padding(14)
      .borderWidth(1)
      .borderColor("#94a3b8")
      .rounded(8),
    Text("ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ ᠪᠣᠯ ᠳᠡᠭᠡᠷ᠎ᠡ ᠡᠴᠡ ᠳᠣᠣᠷ᠎ᠠ ᠪᠢᠴᠢᠳᠡᠭ ᠪᠢᠴᠢᠭ")
      .font("Mongolian")
      .size(22)
      .lineHeight(1.5)
      .color("#1e3a8a")
      .writingMode("vertical-lr")
      .height(230)
      .padding(14)
      .bg("#e0f2fe")
      .rounded(8),
  )
    .flexDirection("row-reverse")
    .gap(20)
    .alignItems("flex-start"),
)
  .gap(28)
  .padding(32)
  .bg("white");

await writeCanvasToFile(root, import.meta.url);
await save("writing-mode-1.pdf", await sone(root).pdf());
