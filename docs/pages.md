# Pages and PDF

Without `page`, a PDF has one page that is as large as the content. With it, the document is divided into pages:

```javascript
const document = Column(
  Text("Annual report").size(28).weight("bold"),
  Text(article).lineHeight(1.6),
).gap(12);

const pdf = await sone(document, { page: "A4", margin: "20mm" }).pdf();
```

`page` is a name from `A3` to `A5`, `B4`, `B5`, `Letter`, `Legal` or `Ledger`, with `landscape` after it if you like, or a size such as `{ width: "100mm", height: "150mm" }`. A number is pixels, of which there are 96 to the inch, so A4 is 794 × 1123.

## Points and millimetres

Plain numbers are pixels. `unit` makes them something else, in the options and in every node:

```javascript
const certificate = await sone(
  Column(Text("Certificate").size(24)).padding(36),
  { unit: "pt", page: { width: 595, height: 842 } },
).pdf();
```

It can be `"pt"`, `"mm"`, `"cm"`, `"in"`, `"pc"` or `"Q"`, or a number of pixels: `96 / 300` is for positions measured in artwork with 300 dots per inch. Values with a unit of their own, such as `"4mm"`, keep it.

## Images of pages

`.pages()` gives you each page as a canvas, to make images of them:

```javascript
const pages = await sone(document, { page: "A4" }).pages();
const first = await pages[0].toBufferAsync("png");
```

## Headers and footers

They can be a node, or a function that gets the page number. They are as wide as the page, so give them the padding that you want at the sides.

```javascript
const pdf = await sone(document, {
  page: "A4",
  margin: "20mm",
  header: Text("Annual report").size(10).padding("8mm", "20mm", 0),
  footer: ({ pageNumber, totalPages }) =>
    Text(`${pageNumber} / ${totalPages}`).size(10).align("right").padding(0, "20mm", "8mm"),
}).pdf();
```

The top and bottom margins are between them and the content.

## Where pages end

Pages end between lines of text, photos, boxes, and rows of grids and tables. You can change that for any node:

- `.pageBreak("before")` starts a new page with it, and `.pageBreak("after")` after it.
- `.pageBreak("avoid")` keeps it on one page, if it fits.
- `PageBreak()` between two nodes starts a new page.

```javascript
const document = Column(
  Text("Chapter one").size(24),
  Text(article),
  Text("Chapter two").size(24).pageBreak("before"),
  Column(Photo("chart.png").width("100%"), Text("Sales in 2026")).pageBreak("avoid"),
);
```

The last page is as high as the others. Use `lastPageHeight: "content"` to cut it off after the content.

## Links, bookmarks and tags

```javascript
const document = Column(
  Text("Contents").heading(1),
  Text(Link("Prices", "#prices").underline()),
  Photo("chart.png").alt("Sales doubled in 2026"),
  Text("Prices").heading(2).anchor("prices"),
);

const pdf = await sone(document, { page: "A4" }).pdf({
  title: "Annual report",
  lang: "en",
  bookmarks: true,
});
```

- `Link(text, url)` in a text, or `.link(url)` on any node, leads to a web page, an address such as `mailto:me@example.com`, or a node with `.anchor("name")`.
- `bookmarks: true` lists the texts with `.heading(1)` to `.heading(6)` at the side of the viewer.
- `tagged: true` tells screen readers what each part is. It is part of `bookmarks: true`. Describe images with `.alt("…")`, and header cells of tables with `.header()`.
- `pdfA: true` writes PDF/A-2b, for archives.

## Smaller files

Photos are stored without loss. `quality: 0.8` stores those without transparency as JPEG:

```javascript
const pdf = await sone(Photo("lake.jpg").width(600)).pdf({ quality: 0.8 });
```

Blurs and shadows have to become pixels in a PDF. `density: 2` makes them sharper, and the file larger.
