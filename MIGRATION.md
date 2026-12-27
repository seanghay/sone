# Moving from Sone 1.4 to 2.0

Sone 2.0 has a new engine. Most documents need a few new names and then look almost the same. Old names throw an error that says what to use, so you can run your code and follow the errors. What changes [without an error](#what-changes-without-an-error) is the part to read first.

Keep some files that 1.4 made, so that you can compare.

```shell
npm install sone@next       # while 2.0 is in beta
npm uninstall skia-canvas   # if you only had it for Sone
npm install shiki           # if you use sone/shiki
```

## Before you start

- **Node.js 22.12 or later.**
- **ES modules only.** `import` works as before, and so does `require("sone")` in Node.js. TypeScript that compiles to CommonJS needs TypeScript 5.8 with `"module": "nodenext"`. Tools that load modules in their own way, such as Jest, may need `import`.
- **Every font has to be loaded.** 1.4 used the fonts of your computer or server when it needed one. 2.0 never does, so a document looks the same everywhere:

  ```javascript
  await Font.load("Inter", ["Inter-Regular.ttf", "Inter-Bold.ttf"]);
  await Font.load("Khmer", "NotoSansKhmer.ttf");
  ```

  - A font that is not loaded is an error. In `.font("Inter", "Arial")`, load Arial too or leave it out. `sans-serif` and the other generic names mean the first font loaded.
  - Characters that none of your fonts has are drawn as an empty box, and a warning names them. This is most often emoji and symbols such as `▼` or `★`, which came from a system font before. `.listStyle("circle")` needs a font with `◦`.
  - Without a bold or italic file, letters are thickened or slanted, with a warning.

## What changes without an error

Compare your documents for these.

**Text**
- Lines can break in other places, mostly in Khmer. They now end where they do in Chrome: Chinese and Japanese between letters, and no line begins with a full stop or a closing quote.
- A blank line, `"\n\n"`, is as high as other lines, and a tab goes to the next multiple of eight spaces.
- Text with `.direction("rtl")` begins at the right. For the left, use `.align("left")`.
- Some rows with wrapped text are taller, where the text used to run over the edge.
- A gradient in the color of a text begins and ends with each span and line, instead of at the corner of the whole text.
- `.lineHeight("18px")` is 18 pixels. It used to be 18 times the font size.
- `.underline(2)`, `.overline(2)` and `.lineThrough(2)` are 2 pixels thick. The number used to be ignored.

**PDF**
- Pages are three quarters of the size. A pixel is 1/96 of an inch, as in CSS, so 794 × 1123 is A4. It used to be 1/72.
- If you laid it out in points, such as 595 × 842 for A4, add `unit: "pt"` to keep the size of the page: `sone(page, { unit: "pt" }).pdf()`. Images of it then have a third more pixels each way, unless you set `density: 0.75`.
- If you add something to the file afterwards, such as a stamp or a form field, multiply its position and size by 0.75.
- Pages break in better places: photos, boxes and rows move to the next page instead of being cut in half. Your document may have another number of pages.

**Photos**
- With only a width or only a height, a photo keeps its shape. It used to be as high or as wide as the image itself. To stretch it, set both.
- Scaled photos are smooth. For pixel art and QR codes there is `.imageRendering("pixelated")`.

**Boxes**
- Text and boxes are drawn exactly where they are, also between two pixels. They used to be moved to whole pixels, so some are up to one pixel away from where they were.
- `.blur()` is twice as strong, as in CSS.
- A shadow does not show through a transparent box.
- Linear gradients follow CSS in boxes that are not square: `45deg` is 45 degrees.
- Filters come before transforms, so `.scale()` also scales a blur or a shadow.
- Borders with a different width on each side stay inside the box.

**Grids** follow CSS:
- Nodes keep their order. Use `.autoFlow("dense")` to fill gaps with later ones.
- A grid in a `Row` is as wide as its content. Use `.flex(1)` to fill the row.
- A list of sizes in `.autoRows()` or `.autoColumns()` starts after those in `.rows()` or `.columns()`.

## New names

| 1.4 | 2.0 |
|---|---|
| `.background()` | `.bg()` |
| `.borderRadius()`, `.cornerRadius()` | `.rounded()` |
| `.borderSmoothing()` | `.cornerSmoothing()` |
| `.huerotate()` | `.hueRotate()` |
| `.direction("row")` | `.flexDirection("row")` |
| `.baseDir("rtl")`, `.textDir("rtl")` | `.direction("rtl")` |
| `.nowrap()`, `.wrap(false)` on a text | `.textWrap("nowrap")` |
| `.lineBreak("knuth-plass")` | `.textWrap("pretty")` |
| `.spacing()` on a table | `.cellSpacing()` |
| `.jpg(0.9)` | `.jpg({ quality: 0.9 })` |
| `import { qrcode } from "sone"` | `import { qrcode } from "sone/qrcode"` |
| `import { toYoloDataset, toCocoDataset } from "sone"` | the same from `"sone/dataset"` |
| `render(node, renderer, config)` | `sone(node, config).canvas()` |
| `renderPages(node, renderer, config)` | `sone(node, config).pages()` |
| `renderWithMetadata(node, renderer, config)` | `sone(node, config).canvasWithMetadata()` |
| `DEFAULT_TEXT_PROPS` | `TEXT_DEFAULTS` |
| the type `Required` | `NonUndefined` |

`Row().wrap("wrap")` keeps its name.

## What is gone

| 1.4 | Instead |
|---|---|
| Drawing on a canvas with `getContext("2d")` | A `Path`, or a `Photo` with an SVG, in the document |
| `canvas.toFile()`, `.saveAs()` and `.toURL()` | `writeFile("a.png", await canvas.toBufferAsync("png"))` |
| `.preserveAspectRatio()` | Leave it out |
| `.hyphenate()` | Soft hyphens, `"\u00ad"`, which the npm package `hyphen` puts into words |
| `.apply({ width: 100 })` | `.width(100)` |
| `.apply({ gridColumnSpan: 2 })` | `.gridColumn("span 2")` |
| `.boxSizing()` | A `Column` with the size and padding around a `Text`; other nodes already include their padding |
| The option `matte` | `sone(node, { background: "white" })` |
| The options `outline`, `page`, `msaa`, `downsample` and `colorType` | See the error |
| A renderer of your own, `renderer`, `calculateLayout`, `compile` and other internals | `sone()` works in Node.js, browsers and edge runtimes without one. `createSone({ fonts })` has fonts of its own |

Colors, lengths, shadows, gradients and filters that are not valid are errors now. Some used to be ignored, or drawn in black. So are pages whose margins leave no room for content, which used to give an empty file.

## Metadata

`canvasWithMetadata()` gives a smaller object, which `JSON.stringify()` accepts. It has the same information in another shape:

- A node has its place in `box`, as `[x, y, width, height]`.
- The lines and words of a text are in `paragraphs`.
- Styles of spans are listed once, in `styles` on the root.
- Text properties are left out if they are as in `TEXT_DEFAULTS`.

The type `SoneMetadata` describes all of it. `toYoloDataset()` and `toCocoDataset()` from `sone/dataset` read it for you. Their boxes now follow `.rotate()` and `.scale()`, and a `Span` no longer counts as a class of its own, so class numbers can change.

## Browsers

1.4 needed a renderer that you wrote. In 2.0 the same `sone()` and `Font` work in a browser, with every format, on WebAssembly. If your bundler does not find `sone.wasm`, say where it is before the first render:

```js
import { configureSkia } from "sone";

configureSkia({ wasmFile: "https://example.com/sone.wasm" });
```

The [changelog](CHANGELOG.md) lists everything that is new. If something is missing here, please [open an issue](https://github.com/seanghay/sone/issues).
