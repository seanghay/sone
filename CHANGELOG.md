# Changelog

Notable changes to Sone. Versions follow [semantic versioning](https://semver.org). For versions before 2.0, see the [GitHub releases](https://github.com/seanghay/sone/releases).

## 2.0.0-beta.4 (2026-12-28)

Lines now end in the same places as in Chrome, and the text properties of CSS that decide about it are there. [Text](docs/text.md) explains them.

### Added

- Soft hyphens, `"\u00ad"`: a line can end there, and then shows a hyphen. `.hyphenateCharacter()` changes what it shows, and `.hyphens("none")` ignores them.
- `.whiteSpaceCollapse("collapse")` treats spaces and line breaks as HTML does. `"preserve-breaks"` and `"break-spaces"` are there too.
- `.wordBreak("break-all")`, `.overflowWrap()`, and `.lineBreak()` with `"strict"`, `"normal"`, `"loose"` and `"anywhere"`.
- `Span("10 km").textWrap("nowrap")` keeps a part of a text on one line.
- `.tabSize(4)` sets how far a tab goes.
- `.align("start")` and `.align("end")`, and `.alignLast()` for the last line of each paragraph.

### Changed

- **Breaking:** Chinese and Japanese lines can end between any two letters, as in browsers. They used to end between words.
- **Breaking:** text with `.direction("rtl")` begins at the right, as the documentation said. For the left, use `.align("left")`.
- **Breaking:** a blank line, `"\n\n"`, is as high as other lines. It had no height. With `.paragraphSpacing()`, it still has none.
- **Breaking:** a tab goes to the next multiple of eight spaces. It had almost no width.
- **Breaking:** `.align("justify")` only makes spaces wider again. To spread the letters of Khmer, Thai or Chinese, add `.textJustify("inter-character")`. The value `"auto"` is gone.
- More fits on a line of Khmer: words that begin with «រ» can now begin a line.

### Fixed

- A line could end between two spans without a space, so that a comma after a bold word began the next line. Non-breaking spaces at the start or end of a span did nothing.
- Spans in right-to-left text were in the wrong order when there was Latin text between them, and numbers in it left a gap.
- `.textWrap("balance")` could divide a word that fits on a line.
- Text after `"\u2028"` was not drawn. It ends a line now, and so does `"\r"`.
- Text next to floats could begin further down than it had to.
- On Windows, lines could end in the wrong places if the first text of a program was vertical.

## 2.0.0-beta.3 (2026-12-27)

### Added

- `.align("justify")` spreads the letters of lines that have no spaces, as in Khmer, Thai or Chinese. `.textJustify()` chooses between that and only making spaces wider.
- `.wordBreak("keep-all")` ends lines only at spaces, so a Khmer name stays whole.
- `.baseline(300)` places a text by the line its letters stand on, for filling in forms.
- `sone(node, { unit: "pt" })` lays out in points, or in `mm`, `cm`, `in`, `pc`, `Q` or any number of pixels.
- `Font.load("Khmer", ["Battambang.ttf", { src: "Moul.ttf", unicodeRange: "U+17E0-17E9" }])` uses a file for some characters only.

### Changed

- **Breaking:** text and boxes are drawn exactly where the layout puts them. They used to be moved to whole pixels, and text always to the one below, so some move by up to one pixel, and tables can be a few pixels less high. The edges of boxes are still sharp in images.
- **Breaking:** a `lineHeight` with a unit, such as `"18px"` or `"14pt"`, is a distance. It used to be a multiple of the font size, whatever the unit. Anything that is not a line height is an error.
- **Breaking:** numbers in metadata have up to three decimals, and a line with its letters spread has a sixth value: the number of gaps between them.
- Pages of PDFs with a size such as `{ width: "100mm", height: "150mm" }` have exactly that size, instead of whole pixels.

### Fixed

- SVGs had no ligatures, joined Arabic letters or Khmer subscripts, so that "Office" became "O ce". Words with these are now drawn as shapes.
- Text in a transparent color could be found and copied in PDFs.

## 2.0.0-beta.2 (2026-12-27)

### Changed

- Vite, webpack, Next.js and Wrangler find the engine without configuration, in development and in builds. `configureSkia({ wasmFile })` is no longer needed on Cloudflare Workers.
- Next.js uses the native engine on the server when it bundles Sone, and deploys it. It used the slower WebAssembly before.

### Fixed

- webpack, Rspack and esbuild failed to build for browsers with `node:fs/promises` or `node:module` not found.
- Edge routes in Next.js could not load the engine.
- `Photo()` and `Font.load()` did not accept `data:` URLs in Node.js and edge runtimes.
- Letters from the second or a later font of `.font("Inter", "Noto Sans Khmer")` were not on the baseline of the first.
- Lines without a `lineHeight` had no room for a taller font further down the list, so they could touch.
- With `letterSpacing`, lines that mix scripts or fonts were measured too wide, or too narrow if it was negative, and broke in the wrong places.

## 2.0.0-beta.1 (2026-12-27)

Sone has a new engine, written in Rust on Skia and Taffy. It replaces `skia-canvas` and Yoga. [MIGRATION.md](MIGRATION.md) has the steps from 1.4.

### Added

- Every output format in browsers and edge runtimes, through WebAssembly.
- Prebuilt native engines for macOS (arm64, x64), Windows (x64) and Linux with glibc (arm64, x64).
- `.minSize()` and `.maxSize()` limit the font size `.autofit()` picks, and `.paragraphSpacing()` adds space between paragraphs.
- `.textScale()` condenses or widens letters, `.fontVariation()` sets the axes of variable fonts, and `.letterSpacing()` accepts sizes such as `"-0.02em"`. `.minTextScale()` lets `.autofit()` condense text before shrinking it.
- `page: "A4"` sets the size of pages, also as `"Letter landscape"` or `{ width: "100mm", height: "150mm" }`. The names are those of `@page` in CSS: A3 to A5, B4, B5, JIS-B4, JIS-B5, Letter, Legal and Ledger.
- Font files can be paths, URLs and bytes in one list, and `{ src: "OldBold.ttf", weight: 700 }` or `{ src, style: "italic" }` corrects a file that is wrong about its own weight or style.
- A warning when a font has no file for bold or italic, and its letters are thickened or slanted instead, and one that names the characters that no loaded font has.
- `createSone({ fonts })` creates a renderer with fonts of its own, separate from `Font`.
- Radial and conic gradients and the `repeating-` forms, which used to draw nothing, and mixing in other color spaces: `linear-gradient(in oklab, red, blue)`.
- Every CSS color syntax wherever a color is accepted: `rgb(255 0 0 / 50%)`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color()` and `color-mix()`. Colors outside sRGB are mapped into it.
- `mm`, `cm`, `in`, `pt`, `pc`, `Q`, `em` and `rem` wherever a length is accepted, and `calc()`, as in `.width("calc(100% - 20px)")`. 1in is 96 pixels.
- `inset` and spread in `.shadow()`, and shadows on photos and on boxes without a background.
- `.borderColor()` and `.borderStyle()` for each side, with `dashed`, `dotted` and `double` lines, and `.outline()` around the border.
- Backgrounds with a size, a position and repeats: `.bg({ image: Photo("dots.png"), size: "24px", repeat: "space" })`. `Noise()` adds grain.
- `Photo().objectPosition("right", "top")`, on both axes.
- `.skew()` and `.transformOrigin()`.
- `.zIndex()`, `.blendMode()`, `.isolate()`, `.mask()`, `.backdropFilter()`, and `.clipPath()` on every node, with `circle()`, `ellipse()`, `inset()` and `polygon()`. PDF and SVG have no backdrop filters, and PDF has no `plus-lighter`, so Sone warns when they are used there.
- Boxes in text: photos, paths and layouts can be children of `Text`, as in `Text("Press ", Photo("key.png").height(16).verticalAlign("middle"))`. They wrap, justify and move to the next page with it.
- `.underlineStyle()`, `.overlineStyle()` and `.lineThroughStyle()` for `double`, `dotted`, `dashed` and `wavy` lines, and `.underlineOffset()`.
- `.fontFeature("ss01")` turns on OpenType features, with `.tabularNums()`, `.smallCaps()` and `.fractions()` for the usual ones.
- `.textTransform()` for uppercase, lowercase and capitalized text, and `.superscript()` and `.subscript()`.
- `.pdf()` takes a `title`, `author`, `subject`, `keywords`, `lang` and dates, `quality` to store photos as JPEG, and `density` for shadows and blurs, which PDF needs as pixels. This works with one page or several.
- Links in PDF and SVG: `Text("Read ", Link("the docs", "https://example.com"))`, and `.link()` on any node. They lead to web pages, mail addresses, telephone numbers, or `"#name"` for a node with `.anchor("name")`.
- `.pdf({ tagged: true })` says what is a heading, paragraph, list, table or image, for screen readers. Texts with `.heading(1)` to `.heading(6)` are headings, table cells with `.header()` are headers, and `.alt("…")` describes images and drawings. `.pdf({ bookmarks: true })` also lists the headings as bookmarks.
- `.pdf({ pdfA: true })` writes PDF/A-2b, for archives.
- Grids have the tracks of CSS: `minmax()`, `repeat()`, `auto-fill`, `auto-fit`, `min-content`, `max-content`, `fit-content()` and percentages, as in `.columns("repeat(auto-fill, minmax(120px, 1fr))")`.
- `.areas("head head", "side main")` names the cells of a grid, and `.gridArea("main")` puts a node there. `.autoFlow()` fills columns first, or goes back to fill gaps with `dense`.
- `.gridColumn("span 2")` and `.gridRow("span 2")` cover two columns or rows wherever there is room.
- `.justifyItems()`, `.justifySelf()`, `.alignItems()` and `.alignSelf()` align nodes in their cells, `.justifyContent()` and `.alignContent()` the grid itself. `start` and `end` work wherever `flex-start` and `flex-end` do.
- Pages break between the rows of a grid or a table, not through them.
- Text flows around a box in it that has `.float("left")` or `.float("right")`, as in `Text(Photo("lake.jpg").width(120).float("left"), article)`.
- `.writingMode("vertical-rl")` sets Japanese and Chinese from top to bottom, with the first line on the right, and `"vertical-lr"` Mongolian, with the first line on the left. Fonts with vertical glyphs and metrics use them. Letters of other scripts lie on their side, and boxes in the text stay upright, so `Text("12月", Text("27"), "日")` has a number across the line.
- `Column(…).columnCount(2)` sets its content in columns, as in a newspaper. Text and boxes go on in the next column, and each page is filled before the next. `.columnFill("auto")` fills columns to the end instead of making them about as high as each other.
- `Path().trim()`, `.roundCorners()` and `.roughen()`.
- `transform` in metadata, for nodes that are drawn through one.
- `Photo().imageRendering("pixelated")` keeps the edges of QR codes and pixel art sharp.
- `configureSkia()` to choose an engine or say where `sone.wasm` is.
- The `SoneCanvas`, `ExportOptions`, `OutputFormat`, `FontSource`, `FontFile` and `PageSize` types.

### Changed

- **Breaking:** Node.js 22.12 or later is needed.
- **Breaking:** the package is only an ES module. `require("sone")` still works in Node.js, which loads ES modules that way since 22.12. Node.js 22.12 itself prints a warning about it, and later versions do not. TypeScript that compiles to CommonJS needs `"module": "nodenext"` and TypeScript 5.8, and tools that load modules in their own way, such as Jest, may need `import`.
- **Breaking:** system fonts are never used and none are bundled. Rendering text before calling `Font.load()` throws an error.
- **Breaking:** text in a font that is not loaded is an error that names the font. It used to be a warning, with the text drawn in another font. `sans-serif`, `monospace` and the other generic names still mean the first font loaded.
- **Breaking:** a photo with only a width or only a height keeps the shape of its image, also with sizes such as `"100%"`. It used to be as high or as wide as the image itself. Leave out `.preserveAspectRatio()`, which is an error now, and set both sides to stretch a photo.
- **Breaking:** `sone/shiki` needs `npm install shiki`, version 3 or 4. It used to be installed for everyone, which took 21 MB.
- **Breaking:** `.canvas()` and `.pages()` return a `SoneCanvas` instead of a `skia-canvas` one. It can be exported in every format, but not drawn on by hand: `getContext()` is an error. Put a `Path` in the document instead, or a `Photo` with an SVG.
- **Breaking:** everything has one name. The others throw an error that says what to use:

  | 1.4 | 2.0 |
  |---|---|
  | `.background()` | `.bg()` |
  | `.borderRadius()`, `.cornerRadius()` | `.rounded()` |
  | `.borderSmoothing()` | `.cornerSmoothing()` |
  | `.huerotate()` | `.hueRotate()` |
  | `.direction("row")` and other flex directions | `.flexDirection("row")` |
  | `.baseDir()`, `.textDir()` | `.direction()` |
  | `.nowrap()`, `.wrap(false)` on a text | `.textWrap("nowrap")` |
  | `.lineBreak("knuth-plass")` | `.textWrap("pretty")` |
  | `.spacing()` on a table | `.cellSpacing()` |
  | `.jpg(0.9)` | `.jpg({ quality: 0.9 })` |
  | `render(node, renderer, config)` | `sone(node, config).canvas()` |
  | `renderPages(node, renderer, config)` | `sone(node, config).pages()` |
  | `renderWithMetadata(node, renderer, config)` | `sone(node, config).canvasWithMetadata()` |
  | `import { qrcode } from "sone"` | `import { qrcode } from "sone/qrcode"` |
  | `import { toYoloDataset, toCocoDataset } from "sone"` | the same from `"sone/dataset"` |
- **Breaking:** `.direction()` sets the text direction of any node, `ltr` or `rtl`, and a `Text` also takes `auto`. In a `Text` it now decides as well which sides `start` and `end` are.
- **Breaking:** the exported type `Required` is now `NonUndefined`.
- **Breaking:** metadata has a compact shape that repeats nothing. It is five to nine times smaller, and `JSON.stringify()` now works on it. Boxes are `[x, y, width, height]` in `box`, text is in `paragraphs`, and span styles are listed once in `styles` on the root. The `SoneMetadata` types describe it, and text props equal to `TEXT_DEFAULTS` are left out.
- **Breaking:** some lines break in different places, mostly in Khmer, and some rows with wrapped text are taller instead of overflowing.
- **Breaking:** lines of Japanese and Chinese no longer begin with a full stop, a closing bracket, a small kana or the like, or end with an opening bracket.
- **Breaking:** photos are smooth when scaled, instead of using the nearest pixel.
- **Breaking:** linear gradients follow CSS in boxes that are not square: `45deg` is 45 degrees, `to top right` ends in the corner, and stops in pixels are pixels.
- **Breaking:** a pixel in a PDF is 1/96 of an inch, as in CSS, so pages of 794 × 1123 are A4 and those of 816 × 1056 are Letter. Pixels used to be points, and everything a third too large. Anything placed in the file by its position, such as a stamp or a form field, needs 0.75 times the numbers.
- **Breaking:** a gradient in the color of a text begins and ends with each span and line it colors. It used to begin at the corner of the whole text, so that some words and lines had only its last color.
- **Breaking:** `.blur()` is as strong as `blur()` in CSS, which is twice as strong as before.
- **Breaking:** a shadow no longer shows through a box that is transparent.
- **Breaking:** a page without room for content, because of its header, footer or margins, is an error. It used to give a PDF of zero bytes.
- **Breaking:** an invalid color, length, shadow, gradient, filter or clip path is an error that names it. Some used to draw in black or be ignored.
- **Breaking:** borders with a different width on each side stay inside the box, meet in the corners at an angle and follow rounded corners.
- **Breaking:** filters are applied before transforms, as in CSS, so `.scale()` also scales a blur or a shadow.
- **Breaking:** `toYoloDataset()` and `toCocoDataset()` give the boxes that nodes have after `.rotate()`, `.scale()` and other transforms.
- **Breaking:** `.underline(2)`, `.overline(2)` and `.lineThrough(2)` are 2 pixels thick. The number used to be ignored. Without one, the line still depends on the font size.
- **Breaking:** an SVG in a `Photo` or a background is drawn as shapes, so it is sharp at any size, in PDFs too. Very complex ones, those with `.imageRendering("pixelated")`, and all in `.svg()` files are still pixels.
- **Breaking:** grids follow CSS in more ways:
  - Nodes keep their order. One that does not fit in what is left of a row no longer lets later ones go before it, unless the grid has `.autoFlow("dense")`.
  - A node over several columns no longer makes `fr` columns wider than the grid.
  - A grid in a `Row` is as wide as its content. Use `.flex(1)` to fill the row.
  - `fr` columns of a grid without a width share by their numbers, instead of each being as wide as its content.
  - Text in `auto` columns wraps when the grid is too narrow, instead of running over the edge.
  - Margins of nodes count when rows and columns are sized.
  - Nodes can share a cell, which used to be an error.
  - A list of sizes in `.autoRows()` and `.autoColumns()` starts at the first row or column that is not in `.rows()` or `.columns()`.
- **Breaking:** pages break in better places, so some documents have different pages:
  - Photos, drawings, boxes without children and those with `.pageBreak("avoid")` move to the next page instead of being cut in half, if they fit on one.
  - The border, shadow or rounded corners of a box stay together with its first and last line.
  - What moves to the next page no longer shows at the end of the page before it as well, and the background of the root fills every page.
- Layout, drawing and encoding run off the main thread in Node.js, so rendering a long document no longer holds up a server.
- PNG images with up to 256 colors are written with a palette, and opaque ones without an alpha channel. The pixels are the same, and the files are often much smaller.

### Removed

- **Breaking:** hyphenation, including `.hyphenate()`.
- **Breaking:** `.apply()` and `.boxSizing()`. Call the method of each property instead of `.apply({ … })`, and `.gridColumn("span 2")` for `.apply({ gridColumnSpan: 2 })`. The size of a `Text` is still without its padding and border, and that of anything else still includes them. For a text in a box of an exact size, put it in a `Column` with the size and the padding.
- **Breaking:** the export options `matte`, `outline`, `page`, `msaa`, `downsample` and `colorType`, which were those of `skia-canvas`. They are errors that say what to do instead.
- **Breaking:** internal functions that were exported by accident, such as `compile`, `calculateLayout`, `renderer`, `findFonts`, `fontBuilder` and `defaultLineBreakerIterator`.

### Fixed

- Lines no longer begin with a full stop, a hyphen, a slash or a closing quote, or end with an opening quote. Mail addresses stay whole. Between words, lines follow the rules of Unicode, as in browsers.
- `qrcode()` works in browsers and edge runtimes, where it failed with `Buffer is not defined`.
- `.autofit()` with `.textWrap("nowrap")` and an ellipsis shrinks the text instead of showing a very large `…`.
- `.autofit()` fits text with `.orientation(90)` or `.orientation(270)` into its box. It used to compare the lines with the wrong side.
- A table with `.cellSpacing()` no longer fails when a row contains an empty child.
- `.pdf()` of something without a width or a height no longer ends the process.
- Boxes with only a background or a border get a page when they are below the end of the last one. They used to be left out.
- `lastPageHeight: "content"` never makes a page taller than `pageHeight`.
- A document that is only a `Text` or a `Grid` is split over pages.
- Highlights no longer cover the underline of the text next to them.
- Spaces between right-to-left spans are where they belong, instead of on the wrong side of a word.
- Text copied from a PDF is complete. Ligatures such as "ffi", many Khmer and Arabic letters, small caps and the spaces between lines used to be missing.
- Condensed text and custom font axes show in SVG files, as outlines.
- SVG files show opacity, filters, shadows and photos in the shape of text. They used to leave them out.
- `toYoloDataset()` and `toCocoDataset()` no longer count every `Span` as a class of its own, which shifted the class numbers.

### Security

- The size of an SVG is capped at 8192 pixels a side, so that a small file cannot use up all memory.
- SVGs that are nested deeper than 200 levels, or whose elements refer to each other so often that a small file would draw millions of shapes, are refused. They could end the process or keep it busy for minutes.
- The WebAssembly engine has a larger stack, and running out of it is an error instead of damaging other data.
