import { Column, Text } from "sone";

export const options = {
  page: "A5",
  margin: 48,
  background: "white",
  footer: ({ pageNumber, totalPages }) =>
    Text(`${pageNumber} of ${totalPages}`)
      .size(16)
      .padding(0, 48, 28),
};

const story = `A page is only a box with a fixed height. When a text is longer than the box, it goes on in the next one, and somebody has to decide where to cut.

Cut through a line, and the letters fall apart. So a page ends between two lines, or between two boxes, two photos or two rows of a table.

Some things have to stay together: a picture and the words under it, or a total and its sum. They say so, and move to the next page as a whole.

The number at the bottom is drawn once for every page. It is an ordinary text, and could as well be a photo or a grid.

Nobody counts lines or measures anything. Add a paragraph, and the pages after it change by themselves.`;

export default Column(
  Text("Where a page ends")
    .size(56)
    .weight(600)
    .lineHeight(1.05)
    .letterSpacing("-0.03em"),
  Text(story).size(24).lineHeight(1.55).paragraphSpacing(14),
).gap(28);
