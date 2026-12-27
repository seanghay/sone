import { Table, TableCell, TableRow, Text } from "sone";

const trains = [
  ["Pursat", "07:00", "10:45"],
  ["Battambang", "07:00", "13:05"],
  ["Poipet", "07:00", "16:30"],
];

const row = (cells, weight, line) =>
  TableRow(
    ...cells.map((text, i) =>
      TableCell(
        Text(text)
          .size(20)
          .weight(weight)
          .align(i === 0 ? "left" : "right"),
      )
        .width(i === 0 ? 260 : 150)
        .padding(14, 0)
        .borderWidth(0, 0, 1, 0)
        .borderColor(line),
    ),
  );

export default Table(
  row(["To", "Departs", "Arrives"], 600, "#111"),
  ...trains.map((train) => row(train, 400, "#d9d7d1")),
)
  .borderWidth(0)
  .padding(40)
  .bg("white");
