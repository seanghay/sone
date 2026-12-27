<div align="center">

<img src="test/fixtures/images/sone.svg" width="72" alt="">

# Sone

**A declarative layout engine for JavaScript.**<br>
Compose documents and images from plain functions, and export them as PDF, PNG, JPG, WebP or SVG.

[![npm](https://img.shields.io/npm/v/sone)](https://www.npmjs.com/package/sone)
[![Tests](https://github.com/seanghay/sone/actions/workflows/tests.yaml/badge.svg?branch=main)](https://github.com/seanghay/sone/actions/workflows/tests.yaml)
[![License](https://img.shields.io/npm/l/sone)](LICENSE)

[Documentation](docs) · [Examples](examples) · [API](docs/api.md) · [Changelog](CHANGELOG.md) · [From 1.4 to 2.0](MIGRATION.md)

</div>

<table>
  <tr>
    <td><a href="examples/invoice.js"><img src="examples/output/invoice.png" alt="Invoice in Khmer and English" width="340"></a></td>
    <td><a href="examples/report.js"><img src="examples/output/report-2.png" alt="Report with a chart and a table" width="340"></a></td>
  </tr>
  <tr>
    <td><a href="examples/certificate.js"><img src="examples/output/certificate-1.png" alt="Certificate" width="340"></a></td>
    <td><a href="examples/social-image.js"><img src="examples/output/social-image.jpg" alt="Image for links to an article" width="340"></a></td>
  </tr>
</table>

> [!NOTE]
> This page is about Sone 2.0, which is in beta: install it with `npm install sone@next`. `npm install sone` gives you 1.4, which has [its own page](https://github.com/seanghay/sone/tree/v1.4.0). Please [report](https://github.com/seanghay/sone/issues) what does not work.

## Features

- **Layout you already know:** flexbox, CSS grid, tables and lists
- **Rich text:** mixed styles, justification, balanced wrapping, tab stops, rotation, gradients and shadows
- **Every script:** right-to-left text, and line breaking for languages without spaces, such as Khmer
- **Multi-page PDF:** automatic page breaks, repeating headers and footers, selectable text, links, bookmarks, tags for screen readers, and PDF/A
- **Graphics:** photos, SVG paths, clipping, filters, smooth corners, and QR codes through `sone/qrcode`
- **Syntax highlighting** with [Shiki](https://shiki.style), through `sone/shiki` after `npm install shiki`
- **Layout metadata:** the position of every node and word, with YOLO and COCO dataset export
- **Fast:** a Rust engine on [Skia](https://skia.org), with no browser involved
- **Runs anywhere:** Node.js, browsers and edge runtimes
- **Fully typed,** with no JSX and no build step

## Installation

```shell
npm install sone@next
```

Sone needs Node.js 22.12 or later, or a browser with WebAssembly SIMD (Chrome 91, Firefox 89, Safari 16.4). It is an ES module, and `require("sone")` works too.
On macOS, Windows and glibc-based Linux, npm installs a prebuilt native engine. Everywhere else, the same engine runs as WebAssembly.

## New in 2.0

- **A new engine,** written in Rust, that runs the same in Node.js, browsers and edge runtimes
- **PDFs** with links, bookmarks, tags for screen readers, and paper sizes such as `page: "A4"`
- **Layout** with the tracks and named areas of CSS grid, text around floats, newspaper columns and vertical text
- **Drawing** with CSS colors and gradients of every kind, blend modes, masks, filters and inset shadows
- **The same result on every computer,** as only fonts that you load are used

Some names have changed since 1.4, and old ones throw an error that says what to use. [The migration guide](MIGRATION.md) has all the steps, and the [changelog](CHANGELOG.md) everything that is new.

## Quick start

```javascript
import { writeFile } from "node:fs/promises";
import { Column, Font, Span, sone, Text } from "sone";

// Sone never uses system fonts, so register at least one.
await Font.load("Inter", "fonts/Inter.ttf");

const card = Column(
  Text("Hello, ", Span("World").color("blue").weight("bold"))
    .size(44)
    .color("black"),
)
  .padding(24)
  .bg("white");

await writeFile("card.png", await sone(card).png());
await writeFile("card.pdf", await sone(card).pdf());
```

## API at a glance

| | |
|---|---|
| `Column`, `Row` | Flexbox containers |
| `Grid` | CSS grid |
| `Text`, `Span`, `TextDefault` | Rich text, styled parts of it, and styles for everything inside |
| `List`, `ListItem` | Bulleted and numbered lists |
| `Table`, `TableRow`, `TableCell` | Tables, with cells that span rows and columns |
| `Photo` | PNG, JPG, WebP and SVG images |
| `Path`, `ClipGroup` | SVG paths, and clipping to one |
| `PageBreak` | Starts a new page |
| `Font`, `createSone` | Loads fonts, for everything or for one renderer |

Style a node by chaining methods such as `.padding(24)`, `.bg("white")` and `.rounded(12)`. `sone(node, options)` then gives you `.pdf()`, `.png()`, `.jpg()`, `.webp()` or `.svg()`.

**Fonts.** List the files of a family together, and `.weight()` and `.style()` pick between them. Any other font you load is a fallback for letters the first one lacks, and a name that is not loaded is an error. If a file is wrong about its own weight or style, say what it is: `{ src: "OldBold.ttf", weight: 700 }`.

```javascript
await Font.load("Inter", ["Inter-Regular.ttf", "Inter-Bold.ttf"]);
await Font.load("Khmer", "NotoSansKhmer.ttf");

Text("Total សរុប").font("Inter").weight("bold");
```

**Grids.** Columns, rows and areas are written as in CSS.

```javascript
Grid(...cards).columns("repeat(auto-fill, minmax(160px, 1fr))").gap(16);

Grid(sidebar.gridArea("menu"), main.gridArea("main"))
  .areas("menu main")
  .columns("200px 1fr");
```

**Floats.** A box in a `Text` can be in the line, or at one side with the text around it.

```javascript
Text(Photo("lake.jpg").width(120).float("left").marginRight(12), article);
```

**Vertical text.** `.writingMode("vertical-rl")` sets Japanese and Chinese from top to bottom, and `"vertical-lr"` Mongolian. Everything else works as in other text.

```javascript
Text("吾輩は猫である。", Span("名前").weight("bold"), "はまだ無い。")
  .font("NotoSansJP")
  .writingMode("vertical-rl")
  .height(400);
```

**Columns.** `.columnCount()` sets text in columns, as in a newspaper. They are balanced, and go on from page to page.

```javascript
Column(Text(article), Photo("lake.jpg").width("100%"), Text(more))
  .columnCount(2)
  .columnGap(24);
```

**Pages.** Set `page` to split a long document into pages, such as `"A4"`, `"Letter landscape"` or `{ width: "100mm", height: "150mm" }`. There are 96 pixels to the inch, so A4 is 794 × 1123. Pages end between lines, photos, boxes and rows of grids and tables, and `.pageBreak("avoid")` keeps anything else together. Headers and footers can be functions.

```javascript
await sone(report, {
  page: "A4",
  margin: "20mm",
  footer: ({ pageNumber, totalPages }) => Text(`${pageNumber} / ${totalPages}`),
}).pdf();
```

**PDF.** Links work in PDF and SVG. Headings can become bookmarks, and tags tell screen readers what each part is.

```javascript
const report = Column(
  Text("Annual report").heading(1),
  Text("See ", Link("the prices", "#prices"), " or ", Link("our site", "https://example.com")),
  Photo("chart.png").alt("Sales doubled in 2026"),
  Text("Prices").heading(2).anchor("prices"),
);

await sone(report).pdf({ title: "Annual report", lang: "en", bookmarks: true });
```

**Metadata.** `canvasWithMetadata()` also tells you where every node and piece of text ended up. It is plain JSON, kept small by using lists. `toYoloDataset()` and `toCocoDataset()` from `sone/dataset` turn it into training data.

```javascript
const { metadata } = await sone(Column(Text("Hello ", Span("world").tag("name"))))
  .canvasWithMetadata();

const [text] = metadata.children;
const [x, y, width, height] = text.box;

for (const [lines] of text.paragraphs) {
  for (const [segments] of lines) {
    for (const [word, x, y, width, height, ascent, style] of segments) {
      console.log(word, x, y, metadata.styles?.[style]?.tag);
    }
  }
}
```

The [documentation](docs) has guides for fonts, pages and PDF, tables, and browsers, and a [reference](docs/api.md) of every method. The [examples](examples) are whole documents to start from, and the [visual tests](test/visual/scenes) over 60 small scenes, with [what they draw](test/visual/expected). The website, [sone.seanghay.com](https://sone.seanghay.com), still describes 1.4.

<details>
<summary><strong>More output samples</strong></summary>
<br>

<table>
  <tr>
    <td><img src="test/visual/expected/resume-1.jpg" alt="Resume" width="340"></td>
    <td><img src="test/visual/expected/app-1.jpg" alt="App interface" width="340"></td>
  </tr>
  <tr>
    <td><img src="test/visual/expected/table-span-combined.jpg" alt="Table with spans" width="340"></td>
    <td><img src="test/visual/expected/grid-1.jpg" alt="Grid" width="340"></td>
  </tr>
  <tr>
    <td><img src="test/visual/expected/text-wrap-balance-1.jpg" alt="Balanced wrapping" width="340"></td>
    <td><img src="test/visual/expected/tab-leader-1.jpg" alt="Tab leaders" width="340"></td>
  </tr>
  <tr>
    <td><img src="test/visual/expected/bidi-mixed.jpg" alt="Bidirectional text" width="340"></td>
    <td><img src="test/visual/expected/shiki-1.jpg" alt="Syntax highlighting" width="340"></td>
  </tr>
  <tr>
    <td><img src="test/visual/expected/path-gradient.jpg" alt="Paths and gradients" width="340"></td>
    <td><img src="test/visual/expected/clip-group.jpg" alt="Clip groups" width="340"></td>
  </tr>
</table>

</details>

## Philosophy

Inspired by Flutter and SwiftUI, Sone lets you focus on **designing** instead of calculating positions manually. Describe your layout as a tree of composable nodes — `Column`, `Row`, `Text`, `Photo` — and Sone figures out where everything goes.

Built for real-world document generation: **invoices, letters, open graph images, reports, resumes**, and anything that needs to look good at scale.

**Just JavaScript, no preprocessors.** Sone does not use JSX or HTML. JSX requires a build step and transpiler config. HTML requires a full CSS parser — and any missing feature becomes a confusing gap for users. Sone's API is plain function calls that work anywhere JavaScript runs, with no setup beyond `npm install`.

**Flexbox for layout.** Powered by [Taffy](https://github.com/DioxusLabs/taffy), a Rust layout engine. If you know CSS flexbox, you already know Sone's layout model.

**Rich text as a first-class citizen.** Mixed-style spans, justification, tab stops, decorations, drop shadows, and gradients — all within a single `Text()` node.

**Pages are just layout.** `page` slices the same node tree into pages. Headers, footers, and page breaks are ordinary nodes. No special mode, no different API.

**Performance.** No browser, no Puppeteer, no CDP. Layout, text and drawing run in Rust on [Skia](https://skia.org/), off the main thread in Node.js. Simple images render in around a millisecond, rich documents in tens of milliseconds.

## Contributing

Bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build and test Sone. To report a vulnerability, see [SECURITY.md](SECURITY.md).

## Acknowledgements

- Thanks [Dmitry Iv.](https://github.com/dy) for donating the `sone` package name.
- [rust-skia](https://github.com/rust-skia/rust-skia) Rust bindings for the Skia graphics library
- [taffy](https://github.com/DioxusLabs/taffy) flexbox layout in Rust
- [node-canvas](https://github.com/Automattic/node-canvas)
- [@napi-rs/canvas](https://github.com/Brooooooklyn/canvas)
- [dropflow](https://github.com/chearon/dropflow)
- [harfbuzz](https://harfbuzz.github.io/)
- [vercel/satori](https://github.com/vercel/satori)
- [recanvas](https://github.com/GuptaSiddhant/recanvas)
- https://jsfiddle.net/vtmnyea8/
- https://raphlinus.github.io/text/2020/10/26/text-layout.html
- https://mrandri19.github.io/2019/07/24/modern-text-rendering-linux-overview.html
- https://www.khmerload.com/article/208169
- [Tep Sovichet](https://github.com/sovichet)
- https://github.com/tdewolff/canvas
- https://github.com/bramstein/typeset

## Related projects

- [KhmerCoders Preview](https://github.com/KhmerCoders/khmercoders-preview) uses Sone
- [Takumi](https://github.com/kane50613/takumi) makes dynamic image rendering simple

## License

[Apache-2.0](LICENSE) © Seanghay Yath

*Seanghay's Optimized Nesting Engine*
