// Text that flows around photos, a quote, a first letter and a note.
import { Column, Photo, Row, Span, sone, Text } from "../../../src/index.ts";
import { relative, save } from "../utils.ts";

const photo = relative("../fixtures/images/kouprey.jpg");
const lake =
  "he Mekong turns around every year. When the rains come, the water of the river is higher than that of the lake, and the Tonle Sap flows back to where it came from. The lake grows to five times its size, and fish swim between the trees of the forest around it.\nIn November the water turns once more, and people celebrate with three days of boat races. Boats are painted, with eyes that look for the way, and up to eighty people row in each of them.";
const forest =
  "Few have seen a kouprey. The wild ox of the north was only described in 1937, and nobody has photographed a living one since 1969. Those who look for it today find its relatives, the banteng and the gaur, which graze at night in the open forest. ";
const khmer =
  "ទន្លេសាបគឺជាបឹងទឹកសាបធំជាងគេនៅអាស៊ីអាគ្នេយ៍ ដែលមានទីតាំងស្ថិតនៅកណ្តាលប្រទេសកម្ពុជា។ បឹងនេះរីកធំឡើងប្រាំដងនៅរដូវវស្សា ហើយត្រីជាច្រើនហែលចូលទៅក្នុងព្រៃលិចទឹក។";
const arabic =
  "بحيرة تونلي ساب هي أكبر بحيرة للمياه العذبة في جنوب شرق آسيا، وتتسع في موسم الأمطار خمسة أضعاف حجمها ثم تعود كما كانت.";

const body = (...children: Parameters<typeof Text>) =>
  Text(...children)
    .size(13)
    .lineHeight(1.5)
    .color("#1e293b");

const quote = Column(
  Text("“Up to eighty people row in each boat.”").size(16).weight("bold"),
)
  .width(150)
  .padding(10, 0)
  .borderWidth(2, 0)
  .borderColor("#0284c7")
  .float("right")
  .margin(6, 0, 6, 16);

const root = Row(
  Column(
    body(
      Column(Text("T").size(58).lineHeight(0.9).weight("bold").color("#0284c7"))
        .float("left")
        .marginRight(6),
      lake.slice(0, 330),
      quote,
      lake.slice(330),
    ).paragraphSpacing(8),
    body(
      Photo(photo)
        .size(130, 90)
        .scaleType("cover")
        .rounded(8)
        .float("left")
        .margin(4, 14, 4, 0),
      Photo(photo)
        .size(60, 60)
        .scaleType("cover")
        .rounded(30)
        .float("right")
        .margin(4, 0, 4, 14),
      forest,
      Span(forest).color("#0369a1"),
    ).align("justify"),
  )
    .gap(18)
    .width(400),
  Column(
    body(
      Column(Text("កំណត់ចំណាំ").weight("bold").size(12), Text("Tonle Sap").size(11))
        .padding(10)
        .bg("#fef3c7")
        .rounded(8)
        .float("right")
        .marginLeft(12),
      khmer,
    )
      .font("NotoSansKhmer", "GoogleSans")
      .lineHeight(1.8),
    body(
      Column().size(70).bg("#fca5a5").rounded(8).float("right").marginLeft(12),
      arabic,
    )
      .font("NotoSansArabic")
      .direction("rtl")
      .lineHeight(1.8),
    body(
      Column().size(60, 40).bg("#86efac").float("left").marginRight(10),
      Column().size(60, 80).bg("#93c5fd").float("left").marginRight(10),
      Column().size(60, 20).bg("#d8b4fe").float("right").marginLeft(10),
      forest,
    ).align("center"),
  )
    .gap(18)
    .width(300),
)
  .gap(32)
  .padding(32)
  .bg("white");

await save("float-1.jpg", await sone(root).jpg());
