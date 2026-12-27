# Tables

```javascript
const table = Table(
  TableRow(
    TextDefault(
      TableCell(Text("Item")).width(200).header(),
      TableCell(Text("Price").align("right")).width(80).header(),
    ).weight("bold"),
  ).bg("#eef2fb"),
  TableRow(TableCell(Text("Tea")), TableCell(Text("$2.00").align("right"))),
  TableRow(TableCell(Text("Coffee")), TableCell(Text("$3.50").align("right"))),
)
  .cellSpacing(12, 8)
  .borderWidth(1)
  .borderColor("#e5e7eb");
```

- **Space in cells:** `.cellSpacing(12, 8)` gives all cells 12 pixels at the left and right, and 8 above and below. A cell with `.padding()` keeps its own.
- **Lines:** the border of a table is also drawn between its cells. Without a border, there are thin lines between cells: `.borderWidth(0)` on the table leaves them out. For lines between rows only, add `.borderWidth(0, 0, 1, 0)` to each cell.
- **Styles for a row:** put its cells in a `TextDefault`. `.bg()` works on tables, rows and cells.
- **Numbers:** `.align("right")` and `.tabularNums()` line up digits, if the font has them.

## Width of columns

A column is as wide as its widest cell. To set it, give a cell of the column a `.width()`; one row is enough. In a `Column`, the border around the table is as wide as the `Column`, also if the cells are not: `.alignSelf("start")` makes it as wide as the cells.

A table does not become narrower to fit where it is, so make sure that the columns are not wider together than the page. `A4` with margins of 50 pixels leaves 694.

## Cells over several columns or rows

```javascript
const table = Table(
  TableRow(
    TableCell(Text("2026")).colspan(2),
  ),
  TableRow(TableCell(Text("Spring")).rowspan(2), TableCell(Text("March"))),
  TableRow(TableCell(Text("April"))),
).cellSpacing(8);
```

A row leaves out the cells that another one covers.

## Long tables

With `page`, a table goes on from page to page and is only divided between rows. The first row is not repeated on the next page.

## Not everything is a table

For cards or columns of a layout, a `Grid` is easier. Its columns can share the room, as in `Grid(...cards).columns("repeat(3, 1fr)").gap(16)`. For a price list with dots between names and prices, use tab stops:

```javascript
const menu = Text("Tea\t$2.00\nCoffee\t$3.50").tabStops(200).tabLeader(".");
```
