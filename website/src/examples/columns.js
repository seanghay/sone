import { Column, Text } from "sone";

const article =
  "Long lines are hard to follow, because the eye loses its place on the way back. Newspapers have known this for centuries, and set their text in columns.\n\nHere the text fills one column and goes on at the top of the next. All of them end at the same height, so nobody has to count lines. On a page that is full, the columns go on to the next page.\n\nA box or a photo in between works too. It stays whole, and moves to the next column if it does not fit.";

export default Column(
  Text("The Daily Column")
    .size(52)
    .weight(700)
    .letterSpacing("-0.04em")
    .paddingBottom(14)
    .borderWidth(0, 0, 3, 0)
    .borderColor("#111"),
  Column(Text(article).size(15).lineHeight(1.55).paragraphSpacing(8))
    .columnCount(3)
    .columnGap(24),
)
  .gap(20)
  .width(720)
  .padding(40)
  .bg("#f6f3e8");
