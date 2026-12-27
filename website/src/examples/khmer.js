import { Column, Text, TextDefault } from "sone";

const text =
  "ភាសាខ្មែរមិនប្រើចន្លោះរវាងពាក្យទេ ដូច្នេះត្រូវស្គាល់ពាក្យជាមុនសិន ទើបអាចចុះបន្ទាត់បានត្រឹមត្រូវ។";

const poster = Column(
  Text("អក្សរខ្មែរ").font("Moul").size(40).lineHeight(1.7),
  Text(text).size(24).lineHeight(1.8),
  Text(
    "Khmer has no spaces between words. Sone knows the words, so that a line never ends in the middle of one.",
  )
    .size(16)
    .lineHeight(1.5)
    .color("#0b4a3f99"),
)
  .gap(16)
  .width(560)
  .padding(40)
  .bg("#f6f3e8");

export default TextDefault(poster).color("#0b4a3f");
