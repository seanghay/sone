# API reference

<!-- Generated from the types in `src` by `npm run docs`. -->

Every method returns its node, so calls can be chained. Lengths are pixels, or CSS lengths such as `"10mm"` and `"50%"`.

[Rendering](#rendering) · [Nodes](#nodes) · [Methods of every node](#methods-of-every-node) · [Methods of text](#methods-of-text) · [Other entries](#other-entries) · [Metadata](#metadata) · [Types](#types)

## Rendering

### `sone(node: SoneNode, config?: SoneRenderConfig)`

Render a node, exposing one method per output format.

On Node the byte-returning methods yield a `Buffer` at runtime (typed as
`Uint8Array`); other runtimes return a plain `Uint8Array`.

It returns:

- **`.jpg(options?: ExportOptions)`** JPEG image.
- **`.png(options?: ExportOptions)`** PNG image.
- **`.svg(options?: ExportOptions)`** SVG vector graphic with live `<text>` elements.
- **`.pdf(options?: PdfOptions)`** PDF document. With `page` or `pageHeight` in the config, it has as many pages as the content needs. Text stays selectable.
- **`.webp(options?: ExportOptions)`** WebP image.
- **`.raw(options?: ExportOptions)`** Raw RGBA pixel buffer.
- **`.canvas()`** The rendered canvas, for custom export.
- **`.canvasWithMetadata()`** The canvas, and where every node, line and word is on it.
- **`.pages()`** One canvas per page, for `page` or `pageHeight` in the config.

The `config`:

- **`unit?: Unit`** What plain numbers stand for, here and in every node: `"pt"` to lay out in points, `"mm"`, or a number of pixels, such as `96 / 300` for artwork with 300 dots per inch. Values that have a unit, such as `"4mm"`, keep it. The default is `"px"`, 1/96 of an inch.
- **`width?: AbsoluteLength`** Canvas width (auto-sized if not specified)
- **`height?: AbsoluteLength`** Canvas height (auto-sized if not specified)
- **`background?: ColorValue`** Canvas background color
- **`cache?: Map<string | Uint8Array, SoneImage>`** Image cache for performance
- **`page?: PageSize`** Divide the document into pages of this size, with the margins inside. `png()` and the other images are still the whole document, as wide as a page; for one per page, use `pages()`.
- **`pageHeight?: AbsoluteLength`** The same with only a height, for pages as wide as `width` or the content
- **`header?: SoneHeaderFooter`** Node (or function returning a node) rendered at the top of every page. When a function, it receives `{ pageNumber, totalPages }` per page.
- **`footer?: SoneHeaderFooter`** Node (or function returning a node) rendered at the bottom of every page. When a function, it receives `{ pageNumber, totalPages }` per page.
- **`margin?: AbsoluteLength | { top?: AbsoluteLength; right?: AbsoluteLength; bottom?: AbsoluteLength; left?: AbsoluteLength; }`** Page margins, such as `20` or `"15mm"`. A single value applies to all sides; an object sets each side individually. Left/right expand the canvas; top/bottom add space between the header/footer bands and the content area.
- **`lastPageHeight?: "uniform" | "content"`** Controls the height of the last page. - `"uniform"` (default) — every page canvas is the same height; the last page has whitespace below the content. - `"content"` — the last page canvas is only as tall as its content.

The options of images:

- **`quality?: number`** 0..1, for jpg and webp. Below 1, a pdf stores photos without transparency as JPEG, which takes less room.
- **`density?: number`** Pixels per unit of images. In a pdf, where a unit is 1/96 of an inch, this is only for what has to become pixels, such as blurs and shadows. An svg has none.

`.pdf()` also takes:

- **`title?: string`** The name of the document, which viewers show instead of the file name.
- **`author?: string`**
- **`subject?: string`**
- **`keywords?: string | string[]`**
- **`lang?: string`** The language it is written in, such as `"en"` or `"km-KH"`.
- **`created?: Date`** Left out unless given, so the same document always gives the same file.
- **`modified?: Date`** The same for when it was last changed.
- **`tagged?: boolean`** Say what is a heading, paragraph, list, table or image, for screen readers. See `.heading()`, `.alt()` and the `.header()` of table cells.
- **`bookmarks?: boolean`** List the headings as bookmarks. Makes the file tagged too.
- **`pdfA?: boolean`** Write PDF/A-2b, for archives.

### `Font`

Font management. System fonts are never used, so at least one font must be
registered before rendering any text.

- **`.load(name: string, source: FontSource)`** Load a font family from paths, URLs or bytes. The weight and style of each file are read from it; give them where the file is wrong. With a `unicodeRange`, a file is only used for those characters.
  <br>`.load("Inter", ["Inter-Regular.ttf", "Inter-Bold.ttf"])`
  <br>`.load("Old", ["Old.ttf", { src: "OldBold.ttf", weight: 700 }])`
  <br>`.load("Khmer", ["Battambang.ttf", { src: "Moul.ttf", unicodeRange: "U+17E0-17E9" }])`
- **`.unload(name: string)`** Unregister a previously loaded font.
- **`.reset()`** Remove every registered font.
- **`.has(name: string)`** Whether a font with this name is registered.

### `createSone(options?: { fonts?: Record<string, FontSource> })`

Create a renderer with fonts of its own, separate from `Font` and from other
renderers. The first font is the default.

On Node.js each renderer lays out and draws on its own thread, and two can work
at the same time. Create one and keep it, rather than one per render.

```javascript
const sone = await createSone({ fonts: { Inter: "fonts/Inter.ttf" } });
const pdf = await sone(Text("Hello")).pdf();
```

### `configureSkia(options: { wasmFile?: WasmSource; engine?: Engine; })`

Choose how the engine loads. Must be called before the first render or
`Font.load()`; afterwards it throws rather than silently having no effect.

- `wasmFile`: a URL for `sone.wasm`, or a compiled `WebAssembly.Module`. Needed
  only if your bundler does not find the file by itself, or to serve it from
  somewhere else. It must come from the installed version of Sone. Node.js uses
  the native addon when there is one, so it does not need this.
- `engine`: `"native"` or `"wasm"` instead of picking automatically, as does
  the `SONE_ENGINE` environment variable.

## Nodes

Each takes the [methods of every node](#methods-of-every-node) as well, except `Span` and `TextDefault`.

### `Column(...children: SoneNode[])`

Creates a vertical layout container

- `children`: child nodes to layout vertically

```javascript
Column(Text("Top"), Text("Bottom")).gap(10)
```

Its own methods:

- **`.columnCount(value: number)`** Divide the content over columns of equal width, as in a newspaper. Text and boxes can go on in the next column, and on the next page. `.columnGap()` is the space between columns, and `.rowGap()` that between the children in one. `.pageBreak("before")` and `"after"` start a new column here, and `"avoid"` keeps a child in one column.
  <br>`Column(Text(article)).columnCount(2).columnGap(24)`
- **`.columnFill(value: "balance" | "auto")`** `"balance"`, the default, makes the columns about as high as each other. `"auto"` fills one after the other, which takes a height or pages to do.

### `Row(...children: SoneNode[])`

Creates a horizontal layout container

- `children`: child nodes to layout horizontally

```javascript
Row(Text("Left"), Text("Right")).gap(10)
```

### `Grid(...children: SoneNode[])`

Creates a CSS grid. Children go into the next free cell, unless they have a
place of their own from `.gridColumn()`, `.gridRow()` or `.gridArea()`.

- `children`: child nodes placed into the grid

```javascript
Grid(Text("A"), Text("B")).columns("1fr", "1fr").columnGap(10)
```

```javascript
Grid(...cards).columns("repeat(auto-fill, minmax(120px, 1fr))")
```

Its own methods:

- **`.columns(...values: GridTrack[])`** The width of each column. `"1fr"` is a share of what is left, `"auto"` is as wide as its content, or shares what is left with `.justifyContent("stretch")`.
  <br>`.columns(120, "1fr"), columns("120px 1fr"), columns("repeat(3, 1fr)")`
- **`.rows(...values: GridTrack[])`** The height of each row, as in `.columns()`.
- **`.autoRows(...values: GridTrack[])`** The height of rows that `.rows()` does not list.
- **`.autoColumns(...values: GridTrack[])`** The width of columns that `.columns()` does not list.
- **`.areas(...rows: string[])`** Name the cells, a string for each row, for `.gridArea()`. `.` has no name.
  <br>`.areas("head head", "side main")`
- **`.autoFlow(value: GridAutoFlow)`** Fill rows or columns first. `dense` also goes back to fill gaps, so that children can be out of order.
- **`.justifyItems(value: AlignItems)`** Align the children across their cells. They fill them by default.

### `Text(...children: Array<SpanNode | InlineNode | string | undefined | null>)`

Creates a text block with mixed content

- `children`: strings, spans, and boxes to place among them

```javascript
Text("Hello ", Span("world").color("red")).size(14)
```

```javascript
Text("Press ", Photo("key.png").height(16).verticalAlign("middle"))
```

Its own methods, next to the [methods of text](#methods-of-text):

- **`.maxLines(value: number)`** Clamp visible lines before drawing
- **`.textOverflow(value: "clip" | "ellipsis")`** Overflow treatment for truncated text
- **`.lineHeight(value: LengthPercentage | "normal")`** How far apart lines are. A number is a multiple of the font size.
  <br>`.lineHeight(1.5)`
  <br>`.lineHeight("18pt")`
- **`.paragraphSpacing(value: Length)`** Space between paragraphs, which newlines separate, in pixels
- **`.align(value: TextAlign)`** Text alignment
- **`.alignLast(value: TextAlign | "auto")`** Align the last line of each paragraph in another way, such as `justify` for a title that goes from one side to the other.
- **`.indent(value: Length)`** Space before the first line of a paragraph
- **`.hangingIndent(value: Length)`** Space before every line of a paragraph but the first
- **`.tabStops(...values: Length[])`** Tab stop positions in pixels, relative to the text content left edge
- **`.tabSize(value: number | string)`** How far apart tab stops are, for text without `.tabStops()`: a number of spaces, which is 8 unless it is set, or a length.
  <br>`.tabSize(4)`
  <br>`.tabSize("20px")`
- **`.tabLeader(char: string)`** Character used to fill tab stop gaps, e.g. "." for dot leader (MS Word style)
- **`.autofit(value?: boolean)`** Scale the font to fill the box: its width if the text does not wrap, else its height
- **`.minSize(value: Length)`** Smallest font size `autofit` may choose, in pixels
- **`.maxSize(value: Length)`** Largest font size `autofit` may choose, in pixels
- **`.minTextScale(value: number)`** How narrow `autofit` may make the letters before it shrinks the font
- **`.orientation(value: 0 | 90 | 180 | 270)`** Text orientation in degrees — affects layout dimensions
- **`.writingMode(value: "horizontal-tb" | "vertical-rl" | "vertical-lr")`** Write from top to bottom: `vertical-rl` for Japanese and Chinese, with the first line on the right, and `vertical-lr` for Mongolian. Lines are as long as the text is high, so set `.height()` to wrap it. Letters such as `あ` and `漢` are upright and others, such as `abc`, lie on their side. A box in the text is upright too: `Text("12")` for two digits next to each other. The top of a line is its left, as in `.align("left")`.
- **`.clipImage(value: PhotoNode)`** Image to display through text letterforms (clip-image effect)
- **`.direction(value: "ltr" | "rtl" | "auto")`** The direction of the paragraphs. `rtl` also aligns them to the right, and `auto` takes that of the first letter.
- **`.textWrap(value: TextWrap)`** Where lines break: `nowrap` for a single line, `balance` for lines of about the same length, `pretty` for even gaps in a paragraph.
- **`.wordBreak(value: WordBreak)`** `keep-all` only ends lines at spaces, for a Khmer name that should stay whole. Unlike in CSS, that goes for every script. `break-all` ends them after any letter.
- **`.lineBreak(value: LineBreak)`** How strict lines are about what they begin with, mostly for Japanese and Chinese. `anywhere` ends them after any character.
- **`.overflowWrap(value: OverflowWrap)`** What happens to a word that is longer than its line. It is divided, unless this is `normal`.
- **`.hyphens(value: Hyphens)`** `none` makes nothing of soft hyphens, `"\u00ad"`.
- **`.hyphenateCharacter(value: string)`** What a line ends with at a soft hyphen, instead of a hyphen
- **`.whiteSpaceCollapse(value: WhiteSpaceCollapse)`** What to do with spaces, tabs and line breaks. All are kept, unless this is `collapse`, for text that is written over several lines of code.
- **`.textJustify(value: TextJustify)`** Where the lines of `.align("justify")` get wider: only at the spaces, or between all letters with `inter-character`, as for Khmer.
- **`.baseline(value: LengthPercentage)`** Place the text by the line its letters stand on, instead of `.top()`. It needs `.position("absolute")`, and is the baseline of the first line.
  <br>`Text("21").position("absolute").left(120).baseline(300)`
- **`.heading(level: 1 | 2 | 3 | 4 | 5 | 6)`** Make it a heading in tagged PDFs and their bookmarks. It does not change how the text looks. `level`: 1 for the title, up to 6.

### `Span(children: string)`

Creates a styled text span

- `children`: the text content

```javascript
Span("Hello").color("red").size(16)
```

It has the [methods of text](#methods-of-text), and `.link(url)`.

### `Link(text: string, url: string)`

Text that leads somewhere, in PDF and SVG. It looks like the text around it.

- `text`: what to click on
- `url`: `http:`, `https:`, `mailto:` or `tel:`, or `#` and the name of an `.anchor()`

```javascript
Text("Read ", Link("the docs", "https://example.com").underline())
```

### `TextDefault(...children: SoneNode[])`

Creates a text defaults container for cascading text properties

- `children`: child nodes that will inherit text properties

```javascript
TextDefault(Text("Hello")).color("blue") // all child text inherits blue color
```

It has the [methods of text](#methods-of-text), and these of `Text`:

- **`.direction(value: "ltr" | "rtl" | "auto")`** The direction of the paragraphs in it, not of its boxes
- **`.textWrap(value: TextWrap)`** See `.textWrap()` of `Text`
- **`.wordBreak(value: WordBreak)`** See `.wordBreak()` of `Text`
- **`.lineBreak(value: LineBreak)`** See `.lineBreak()` of `Text`
- **`.overflowWrap(value: OverflowWrap)`** See `.overflowWrap()` of `Text`
- **`.hyphens(value: Hyphens)`** See `.hyphens()` of `Text`
- **`.hyphenateCharacter(value: string)`** See `.hyphenateCharacter()` of `Text`
- **`.whiteSpaceCollapse(value: WhiteSpaceCollapse)`** See `.whiteSpaceCollapse()` of `Text`
- **`.tabSize(value: number | string)`** See `.tabSize()` of `Text`
- **`.alignLast(value: TextAlign | "auto")`** See `.alignLast()` of `Text`
- **`.textJustify(value: TextJustify)`** See `.textJustify()` of `Text`
- **`.maxLines(value: number)`** See `.maxLines()` of `Text`
- **`.textOverflow(value: "clip" | "ellipsis")`** See `.textOverflow()` of `Text`
- **`.lineHeight(value: LengthPercentage | "normal")`** See `.lineHeight()` of `Text`
- **`.paragraphSpacing(value: Length)`** See `.paragraphSpacing()` of `Text`
- **`.align(value: TextAlign)`** See `.align()` of `Text`
- **`.indent(value: Length)`** See `.indent()` of `Text`

### `List(...children: Array<ListItemNode | null | undefined>)`

Creates a vertical list container — like HTML ul/ol

- `children`: ListItem nodes

```javascript
List(
  ListItem(Text("First")),
  ListItem(Text("Second")),
).listStyle("disc").markerGap(10).gap(6)
```

Its own methods:

- **`.listStyle(value: "disc" | "circle" | "square" | "decimal" | "dash" | "none" | string | SpanNode | ((index: number) => SpanNode))`** Bullet/numbering style: "disc" (•), "circle" (◦), "square" (▪), "dash" (–), "decimal", "none", custom string, a SpanNode for full styling, or an arrow function `(index: number) => SpanNode` for dynamic per-item markers (index is 0-based)
- **`.markerGap(value: LengthPercentage)`** Gap between marker and item content (default: 8)
- **`.markerOffset(value: Length)`** Top and bottom padding applied to each marker (default: 0)
- **`.startIndex(value: number)`** Starting number for decimal lists — named startIndex because "start" is taken by LayoutProps (CSS inset-inline-start)

### `ListItem(...children: SoneNode[])`

Creates a list item with auto-generated marker — like HTML li

- `children`: content nodes

```javascript
ListItem(Text("Hello world"))
```

### `Table(...children: TableRowNode[])`

Creates a table. Columns are as wide as their widest cell, unless cells have a
width.

- `children`: rows

```javascript
Table(
  TableRow(TableCell(Text("Item")), TableCell(Text("Price"))),
  TableRow(TableCell(Text("Tea")), TableCell(Text("$2"))),
).cellSpacing(12, 6).borderWidth(1).borderColor("silver")
```

Its own methods:

- **`.cellSpacing(...values: LengthPercentage[])`** Padding for the cells that do not have their own.
  <br>`.cellSpacing(8) // on every side`
  <br>`.cellSpacing(12, 6) // left and right, then top and bottom`

### `TableRow(...children: Array<TextDefaultNode | TableCellNode | null | undefined>)`

Creates a row of a table. Pages break between rows, not through them.

- `children`: cells, or a `TextDefault` with cells

```javascript
TableRow(TableCell(Text("Tea")), TableCell(Text("$2"))).bg("ivory")
```

### `TableCell(...children: SoneNode[])`

Creates a cell of a table.

- `children`: content nodes

```javascript
TableCell(Text("Total").weight("bold")).colspan(2).padding(8)
```

Its own methods:

- **`.colspan(value: number)`** How many columns the cell covers
- **`.rowspan(value: number)`** How many rows the cell covers
- **`.header(of?: "column" | "row" | "both")`** Say in tagged PDFs that it is the header of its column, unless told otherwise. It does not change how the cell looks.

### `Photo(src: string | Uint8Array)`

Creates an image display node. With only a width or only a height, the other
follows from the shape of the image, or from `.aspectRatio()`. Without both, it
is as large as the image.

- `src`: image URL or buffer data, resolved before rendering

```javascript
Photo("./image.jpg").width("100%")
```

```javascript
Photo("./image.jpg").size(200, 100).scaleType("cover")
```

Its own methods:

- **`.scaleType(value: "cover" | "fill" | "contain", alignment?: number)`** How image fits container
- **`.scaleType(value: "cover" | "fill" | "contain", alignment?: "center" | "end" | "start")`** How image fits container
- **`.flipHorizontal(value?: boolean)`** Mirror the image from left to right
- **`.flipVertical(value?: boolean)`** Mirror the image from top to bottom
- **`.imageRendering(value: "auto" | "pixelated")`** How to scale the image: smoothly, or `pixelated` with hard edges
- **`.objectPosition(x: PositionX, y?: PositionY)`** Where the image goes in its box when it is cropped or does not fill it
  <br>`Photo(src).scaleType("cover").objectPosition("center", "top")`
  <br>`Photo(src).scaleType("contain").objectPosition("100%", 10)`

### `Path(d: string)`

Creates an SVG path drawing node

- `d`: SVG path data string

```javascript
Path("M10,10 L50,50 Z").fill("red").stroke("black").strokeWidth(2)
```

Its own methods:

- **`.stroke(value: ColorValue)`** Outline color
- **`.strokeWidth(value: Length)`** How thick the line is
- **`.strokeLineCap(value: "butt" | "round" | "square")`** How the ends of the line look
- **`.strokeLineJoin(value: "bevel" | "miter" | "round")`** How the corners of the line look
- **`.strokeMiterLimit(value: number)`** How far a sharp corner may stick out before it is cut off
- **`.strokeDashArray(...values: Length[])`** Dash pattern
- **`.strokeDashOffset(value: Length)`** How far into the dashes the line begins
- **`.fill(value: ColorValue)`** Fill color
- **`.fillOpacity(value: number)`** 0 is invisible, 1 is solid
- **`.fillRule(value: "evenodd" | "nonzero")`** What is inside where the path crosses itself
- **`.scalePath(value: number)`** Uniform scaling of the path
- **`.trim(from: number, to: number)`** Draw only a part of the stroke. The fill stays whole.
  <br>`Path(ring).trim(0, 0.75) // the first three quarters`
- **`.roundCorners(radius: Length)`** Round the sharp corners of the path
- **`.roughen(amount: number, segment?: number, seed?: number)`** Make the path look drawn by hand `amount`: how far it strays, in pixels. `segment`: how long the pieces are that it is cut into. `seed`: another number gives another line.

### `ClipGroup(path: string, ...children: SoneNode[])`

Creates a layout container that clips all children to an SVG path shape.
Useful for shape-masked composites: photo collages, custom avatar frames, etc.

- `path`: SVG path string defining the clip region (coordinates relative to the node's top-left corner)
- `children`: content nodes rendered inside the clip

```javascript
ClipGroup("M 75 0 L 150 150 L 0 150 Z",
  Photo(img).size(150, 150),
).size(150, 150)
```

### `Noise(options?: NoiseOptions)`

Grain for backgrounds and masks. The same options always give the same grain.

```javascript
Column().size(400).bg("#e8dcc8", Noise({ opacity: 0.2 }))
```

- **`frequency?: number | [x: number, y: number]`** How fine the grain is, from about 0.01 for clouds to 1 for sand. Two numbers are for across and down.
- **`octaves?: number`** Layers of ever finer detail, from 1 to 10.
- **`seed?: number`** Another number gives another pattern.
- **`color?: ColorValue`**
- **`opacity?: number`** How strong the grain is, from 0 to 1.
- **`turbulence?: boolean`** Veins as in marble or smoke, instead of even grain.

### `PageBreak()`

Inserts an explicit page break at this position in the layout.
Only takes effect with `page` or `pageHeight` in the config, and in columns.

```javascript
Column(
    Text("Page 1 content"),
    PageBreak(),
    Text("Page 2 content"),
  )
```

## Methods of every node

- **`.tag(value: string)`** Set debug tag
- **`.alignContent(value: AlignContent)`** Where the lines of a wrapping row, or the rows of a grid, are when there is room left
- **`.alignItems(value: AlignItems)`** Where children are across the direction they are laid out in
- **`.alignSelf(value: AlignItems)`** The same as `.alignItems()` of the parent, for this node alone
- **`.aspectRatio(value: number)`** Width divided by height, to find one from the other
- **`.borderWidth(all: Length)`** Border width with CSS-like shorthand values
  <br>`.borderWidth(10) // all sides`
  <br>`.borderWidth(10, 20) // top/bottom, left/right`
  <br>`.borderWidth(10, 20, 30) // top, left/right, bottom`
  <br>`.borderWidth(10, 20, 30, 40) // top, right, bottom, left`
- **`.borderWidth(topBottom: Length, leftRight: Length)`**
- **`.borderWidth(top: Length, leftRight: Length, bottom: Length)`**
- **`.borderWidth(top: Length, right: Length, bottom: Length, left: Length)`**
- **`.borderColor(top: ColorValue, right?: ColorValue, bottom?: ColorValue, left?: ColorValue)`** Border color, with the same shorthand as `borderWidth`
  <br>`.borderColor("red") // all sides`
  <br>`.borderColor("red", "blue") // top/bottom, left/right`
- **`.borderStyle(top: BorderStyle, right?: BorderStyle, bottom?: BorderStyle, left?: BorderStyle)`** Border style, with the same shorthand as `borderWidth`
  <br>`.borderStyle("dashed")`
  <br>`.borderStyle("none", "none", "double") // only below`
- **`.outline(width: Length, style?: BorderStyle, color?: ColorValue)`** A line around the border, which takes no space
  <br>`.outline(2, "solid", "blue").outlineOffset(3)`
- **`.outlineOffset(value: Length)`** Space between the border and the outline. Negative moves it inside.
- **`.margin(all: LengthPercentage | "auto")`** Margin with CSS-like shorthand (same pattern as borderWidth)
- **`.margin(topBottom: LengthPercentage | "auto", leftRight: LengthPercentage | "auto")`**
- **`.margin(top: LengthPercentage | "auto", leftRight: LengthPercentage | "auto", bottom: LengthPercentage | "auto")`**
- **`.margin(top: LengthPercentage | "auto", right: LengthPercentage | "auto", bottom: LengthPercentage | "auto", left: LengthPercentage | "auto")`**
- **`.marginTop(value: LengthPercentage | "auto")`** Space above the node
- **`.marginBottom(value: LengthPercentage | "auto")`** Space below the node
- **`.marginLeft(value: LengthPercentage | "auto")`** Space to the left of the node
- **`.marginRight(value: LengthPercentage | "auto")`** Space to the right of the node
- **`.padding(all: LengthPercentage)`** Padding with CSS-like shorthand (same pattern as borderWidth)
- **`.padding(topBottom: LengthPercentage, leftRight: LengthPercentage)`**
- **`.padding(top: LengthPercentage, leftRight: LengthPercentage, bottom: LengthPercentage)`**
- **`.padding(top: LengthPercentage, right: LengthPercentage, bottom: LengthPercentage, left: LengthPercentage)`**
- **`.paddingTop(value: LengthPercentage)`** Space inside the node, above its content
- **`.paddingBottom(value: LengthPercentage)`** Space inside the node, below its content
- **`.paddingLeft(value: LengthPercentage)`** Space inside the node, to the left of its content
- **`.paddingRight(value: LengthPercentage)`** Space inside the node, to the right of its content
- **`.display(value: "none" | "flex" | "contents")`** `none` leaves the node out. `contents` puts its children in its place.
- **`.flex(value: number)`** Share the room that is left with the other children, by this number
- **`.basis(value: LengthPercentage | "auto")`** The size before the node grows or shrinks
- **`.flexDirection(value: "row" | "column" | "row-reverse" | "column-reverse")`** Which way children are laid out
- **`.direction(value: "ltr" | "rtl")`** Whether boxes go from left to right or from right to left, as in CSS `direction`. `.flexDirection()` is for rows and columns.
- **`.rowGap(value: LengthPercentage)`** Space between rows
- **`.gap(value: LengthPercentage)`** Space between children
- **`.columnGap(value: LengthPercentage)`** Space between columns
- **`.grow(value: number)`** How much of the room that is left the node takes
- **`.shrink(value: number)`** How much the node gives way when there is too little room. 0 keeps its size.
- **`.wrap(value: "wrap" | "nowrap" | "wrap-reverse")`** Start a new line when children do not fit in one
- **`.justifyContent(value: JustifyContent)`** Where children are along the direction they are laid out in
- **`.gridColumn(start: number, span?: number)`** The column to start in, and how many to cover. `"span 2"` covers two wherever there is room, as in CSS.
- **`.gridColumn(span: GridSpan)`**
- **`.gridRow(start: number, span?: number)`** The row to start in, and how many to cover, or for example `"span 2"`.
- **`.gridRow(span: GridSpan)`**
- **`.gridArea(name: string)`** The place with this name in the `.areas()` of the grid.
- **`.justifySelf(value: AlignItems | "auto")`** Align a child of a grid across its cell.
- **`.left(value: LengthPercentage)`** Distance from the left, with `.position()`
- **`.right(value: LengthPercentage)`** Distance from the right, with `.position()`
- **`.bottom(value: LengthPercentage)`** Distance from the bottom, with `.position()`
- **`.top(value: LengthPercentage)`** Distance from the top, with `.position()`
- **`.start(value: LengthPercentage)`** Distance from where text starts: the left, or the right with `.direction("rtl")`
- **`.end(value: LengthPercentage)`** Distance from where text ends: the right, or the left with `.direction("rtl")`
- **`.size(width: LengthPercentage | "auto", height?: LengthPercentage | "auto")`** Set width and height together - height defaults to width if omitted (square)
- **`.width(value: LengthPercentage | "auto")`** A number is pixels. A percentage is of the parent.
- **`.height(value: LengthPercentage | "auto")`** A number is pixels. A percentage is of the parent.
- **`.maxWidth(value: LengthPercentage)`** The node is never wider
- **`.maxHeight(value: LengthPercentage)`** The node is never higher
- **`.minWidth(value: LengthPercentage)`** The node is never narrower
- **`.minHeight(value: LengthPercentage)`** The node is never lower
- **`.position(value: "absolute" | "relative" | "static")`** `absolute` takes the node out of the layout and places it in its parent. `relative` moves it from where it would be.
- **`.inset(value: LengthPercentage)`** Distance from all sides, with `.position()`
- **`.overflow(value: "visible" | "hidden" | "scroll")`** Nothing is cut off by this. Use `.clipPath("inset(0)")` for that.
- **`.pageBreak(value: "before" | "after" | "avoid")`** Start a page `before` or `after` this, or `avoid` splitting it over two. In a box with `.columnCount()`, this is about columns instead. Lines, photos, boxes without children and rows of a grid or a table are never split, unless they are higher than a page.
- **`.translateX(value: LengthPercentage)`** CSS-like transforms. Percentages are of the node's own size.
- **`.translateY(value: LengthPercentage)`** Move the node down without moving others. A percentage is of its own height.
- **`.rotate(value: number)`** Turn the node clockwise, in degrees, without moving others
- **`.scale(value: number)`** Uniform scaling
- **`.scale(x: number, y: number)`** Separate x/y scaling
- **`.skew(x: number, y?: number)`** Lean over by a number of degrees along x and y
- **`.transformOrigin(x: PositionX, y?: PositionY)`** The point that `rotate`, `scale` and `skew` leave in place
  <br>`.transformOrigin("left", "top")`
  <br>`.transformOrigin("50%", 20)`
- **`.bg(...values: BackgroundValue[])`** Background - supports colors, gradients, images and `Noise()`. Later ones are drawn over earlier ones.
  <br>`.bg("red")`
  <br>`.bg("linear-gradient(...)")`
  <br>`.bg(Photo("url"))`
  <br>`.bg({ image: Photo("url"), size: "24px", repeat: "space" })`
- **`.opacity(value: number)`** 0 is invisible, 1 is solid
- **`.verticalAlign(value: "baseline" | "middle" | "top" | "bottom")`** Where the node is in its line, for boxes inside `Text`. `baseline` puts the first line of text in the box on the baseline, or the bottom of a box without text. `middle` is halfway up a lowercase letter.
- **`.float(value: "left" | "right" | "none")`** Put a box in a `Text` on the left or the right, and let the text flow around it. It starts at the line it is in, and `.margin()` keeps the text away. Lines next to it are filled one by one, whatever `.textWrap()` says.
  <br>`Text(Photo("lake.jpg").width(120).float("left").marginRight(12), article)`
- **`.link(url: string)`** Make the whole node a link, in PDF and SVG `url`: `http:`, `https:`, `mailto:` or `tel:`, or `#` and the name of an `.anchor()`.
  <br>`Photo("logo.svg").link("https://example.com")`
- **`.anchor(name: string)`** Name this place, so that links can lead to it
  <br>`Text("Prices").anchor("prices") // Link("See prices", "#prices")`
- **`.alt(text: string)`** Say what the node shows, for people who cannot see it. In tagged PDFs, the node becomes a figure with this text, and what is in it is left out. An empty text marks decoration.
- **`.zIndex(value: number)`** Draw over siblings with a lower value and under those with a higher one. It is 0 unless set. A node always stays with its parent.
- **`.blendMode(value: BlendMode)`** Mix with what is behind the node. PDF has no `plus-lighter`.
- **`.isolate(value?: boolean)`** Keep blend modes inside the node from mixing with what is behind it
- **`.clipPath(value: string)`** Show only the part inside a shape `value`: an SVG path in pixels from the top left, or `circle()`, `ellipse()`, `inset()`, `polygon()` or `path()` as in CSS.
  <br>`.clipPath("circle(40% at 50% 50%)")`
- **`.mask(...values: BackgroundValue[])`** Show the node only where its mask is opaque. Takes what `bg` takes.
  <br>`.mask("linear-gradient(black, transparent)")`
- **`.maskMode(value: "alpha" | "luminance")`** Mask by opacity, or by how bright the mask is
- **`.backdropFilter(value: string)`** Filter what is behind the node, which shows if its background is translucent. PDF and SVG files leave it out.
  <br>`.backdropFilter("blur(12px)")`
- **`.rounded(...values: Length[])`** Corner radius: one for all, or each from the top left clockwise.
- **`.cornerSmoothing(value: number)`** Make rounded corners flow into the sides, from 0 to 1
- **`.corner(value: "cut" | "round")`** Whether `.rounded()` rounds the corners or cuts them off
- **`.shadow(...values: Array<CssShadowProperties | string>)`** CSS box-shadow
  <br>`.shadow("2px 2px 4px rgb(0 0 0 / 30%)")`
  <br>`.shadow("inset 0 0 0 2px red")`
- **`.blur(value: Length)`** Blur the node, as `blur()` in CSS
- **`.brightness(value: number)`** 0 is black, 1 leaves it as it is
- **`.contrast(value: number)`** 0 is gray, 1 leaves it as it is
- **`.grayscale(value: number)`** 0 leaves it as it is, 1 takes all color away
- **`.hueRotate(value: number)`** Shift all colors around the color wheel, in degrees
- **`.invert(value: number)`** 0 leaves it as it is, 1 makes it a negative
- **`.saturate(value: number)`** 0 takes all color away, 1 leaves it as it is
- **`.sepia(value: number)`** 0 leaves it as it is, 1 makes it brown like an old photo

## Methods of text

Of `Text`, `Span`, `Link` and `TextDefault`.

- **`.color(value: ColorValue | GradientNode[])`** Text color or gradient
- **`.size(value: LengthPercentage)`** Font size in pixels, or relative to the text around it: `"1.5em"`
- **`.font(...values: FontValue[])`** Font family stack
- **`.style(value: "normal" | "italic" | "oblique")`** `italic` and `oblique` need a font file for it, or letters are slanted
- **`.weight(value: "normal" | "bold" | "lighter" | "bolder" | string | number)`** Font weight
- **`.letterSpacing(value: Length)`** Space between characters: pixels, or relative to the font size such as `"-0.02em"`
- **`.wordSpacing(value: Length)`** Spacing between words
- **`.textScale(value: number)`** Horizontal scale of the letters: 0.8 makes them 20% narrower
- **`.fontVariation(axis: string, value: number)`** Set an axis of a variable font
  <br>`.fontVariation("wdth", 75)`
- **`.fontFeature(tag: string, value?: number | boolean)`** Turn an OpenType feature of the font on or off, by its four-letter tag. A font without the feature ignores it.
  <br>`.fontFeature("ss01")`
  <br>`.fontFeature("liga", 0) // no ligatures`
- **`.tabularNums(value?: boolean)`** Digits that are all as wide, so that they line up in columns
- **`.smallCaps(value?: boolean)`** Lowercase letters as small capitals, if the font has them
- **`.fractions(value?: boolean)`** Fractions such as `1/2` as one sign, if the font has them
- **`.textTransform(value: "none" | "uppercase" | "lowercase" | "capitalize")`** Change the case of letters
- **`.superscript()`** Small letters above the others, as in x². They are the font's own if it has them for all of the text.
- **`.subscript()`** Small letters below the others, as in H₂O
- **`.underline(value?: Length | "auto")`** Without a thickness, it depends on the font size
- **`.underlineColor(value?: ColorValue | null)`** Without a color, it is that of the text
- **`.underlineStyle(value: DecorationStyle)`** What the underline looks like
- **`.underlineOffset(value: Length)`** How far below the baseline the underline is. Negative moves it up.
- **`.lineThrough(value?: Length | "auto")`** Strikethrough thickness
- **`.lineThroughColor(value?: ColorValue | null)`** Without a color, it is that of the text
- **`.lineThroughStyle(value: DecorationStyle)`** What the line through the text looks like
- **`.overline(value?: Length | "auto")`** Overline thickness
- **`.overlineColor(value?: ColorValue | null)`** Without a color, it is that of the text
- **`.overlineStyle(value: DecorationStyle)`** What the line above the text looks like
- **`.highlight(value?: ColorValue | null)`** A color behind the text, as from a marker
- **`.dropShadow(...values: Array<CssShadowProperties | string>)`** Shadows of the letters
  <br>`.dropShadow("0 2px 4px rgb(0 0 0 / 40%)")`
- **`.strokeColor(value: ColorValue)`** Text outline color
- **`.strokeWidth(value: Length)`** Text outline width
- **`.offsetY(value: Length)`** Move the letters down, or up if it is negative
- **`.direction(value: "ltr" | "rtl")`** The direction of this part, if it is not that of the text around it
- **`.tag(value: string)`** Debug identifier for development

## Other entries

`import { qrcode } from "sone/qrcode"`

### `qrcode(data: QrCodeGenerateData, options?: QrCodeGenerateSvgOptions)`

An SVG file with a QR code of `data`.

`import { toYoloDataset, toCocoDataset } from "sone/dataset"`

### `toYoloDataset(metadata: SoneMetadata, options?: YoloExportOptions)`

Transform a `SoneMetadata` tree into a YOLO bounding-box dataset.

```javascript
// Node-level, all types (default)
const ds = toYoloDataset(metadata);
console.log(ds.toTxt());

// Segment-level for tagged text only, skip untagged
const ds = toYoloDataset(metadata, {
  granularity: "segment",
  include: ["text"],
  catchAllClass: null,
});

// Document layout analysis: section / total / margin-row classes
const ds = toYoloDataset(metadata, {
  granularity: "line",
  include: ["text", "photo"],
  catchAllClass: "content",
});

// Write files
await fs.writeFile("labels.txt", ds.toTxt());
await fs.writeFile("labels.json", JSON.stringify(ds.toJSON(), null, 2));
```

The `options`:

- **`granularity?: YoloGranularity`** Granularity at which bboxes are emitted for text nodes. Non-text nodes always emit at node level regardless of this setting.
- **`include?: YoloNodeType[]`** Node types to include. Mix and match freely.
- **`catchAllClass?: string | null`** Class name assigned to nodes/segments that carry no `.tag()`. Pass `null` to silently skip untagged items.

### `toCocoDataset(metadata: SoneMetadata, options?: CocoExportOptions)`

Transform a `SoneMetadata` tree into a COCO bounding-box dataset.

Reuses the same granularity / include / catchAllClass options as
`toYoloDataset`. Category IDs are 1-based and assigned alphabetically.
Bbox coordinates are absolute pixels in `[x, y, width, height]` format.

```javascript
const { metadata } = await sone(root).canvasWithMetadata();

const ds = toCocoDataset(metadata, {
  granularity: "line",
  include: ["text", "photo"],
  catchAllClass: "content",
  fileName: "invoice-001.jpg",
});

await fs.writeFile("annotations.json", JSON.stringify(ds.toJSON(), null, 2));
```

The `options` are those above, and:

- **`imageId?: number`** Numeric ID assigned to the image entry.
- **`fileName?: string`** File name recorded in the image entry.
- **`supercategory?: string`** `supercategory` field written to every category entry.

`import { createSoneHighlighter } from "sone/shiki"`, after `npm install shiki`

### `createSoneHighlighter(options: SoneHighlighterOptions)`

Create a Sone-compatible syntax highlighter backed by Shiki.
Pre-loads the given themes and languages so that `Code()` is synchronous.

```javascript
const { Code } = await createSoneHighlighter({
  themes: ["github-dark"],
  langs: ["typescript"],
});
const png = await sone(Code("const a = 1;", { lang: "typescript" })).png();
```

`Code()` takes the code, and:

- **`lang: BundledLanguage`**
- **`theme?: BundledTheme`**
- **`fontSize?: number`** Font size in pixels. Default: 12
- **`fontFamily?: string[]`** Font families in priority order. Default: ["monospace"]
- **`lineHeight?: LengthPercentage | "normal"`** Line height multiplier. Default: inherited
- **`paddingX?: number`** Horizontal padding inside the code block. Default: 12
- **`paddingY?: number`** Vertical padding inside the code block. Default: 8

## Metadata

What `canvasWithMetadata()` gives as `metadata`. It can be written with `JSON.stringify()`. The root is a `SoneMetadata`, and `children` are of the type `SoneMetadataNode`.

### `SoneMetadata`

The root node, with the styles of all spans.

- **`styles?: SpanProps[]`** Props equal to `TEXT_DEFAULTS` are left out, whatever the node has.

### `SoneMetadataBox`

Pixels from the top left corner of the canvas.

```ts
type SoneMetadataBox = [
  x: number,
  y: number,
  width: number,
  height: number,
];
```

### `SoneMetadataLine`

`width` is without justification, which divides what is left of the
paragraph's width over this many `spaces`, or if there are any over the `gaps`
between letters. `baseline` is from the line's top.

```ts
type SoneMetadataLine = [
  segments: SoneMetadataSegment[],
  width: number,
  height: number,
  baseline: number,
  spaces?: number,
  gaps?: number,
];
```

### `SoneMetadataNode`

A box that is divided over columns or their pages is there once for each part.

- **`type: Exclude<NonNullable<SoneNode>["type"], "text-default">`**
- **`tag?: string`**
- **`box: SoneMetadataBox`**
- **`margin?: SoneMetadataSides`**
- **`padding?: SoneMetadataSides`**
- **`end?: [right: number, bottom: number]`** The right and bottom position as Yoga computes them. The left and top ones are the distance between this box and its parent's.
- **`transform?: SoneMetadataTransform`** The matrix `[a, b, c, d, e, f]` that the node and what is inside it are drawn through, as in CSS `matrix()` but from the top left corner of the canvas. Boxes and text are where layout put them, before any transform.
- **`props?: LayoutProps | ColumnProps | GridProps | PhotoProps | TextProps | PathProps | TableProps | TableCellProps`** What was set on the node, and for text also what it inherits. For text, props equal to `TEXT_DEFAULTS` are left out.
- **`children?: SoneMetadataNode[]`**
- **`text?: Array<string | [text: string, style: number]>`** The text as it was given, except for `textTransform` and `whiteSpaceCollapse`: strings, and spans with their style. A box is `"\ufffc"` here and in `paragraphs`, and is in `children` if it is not cut off.
- **`paragraphs?: SoneMetadataParagraph[]`** The text as it was laid out.

### `SoneMetadataParagraph`

Text up to a newline. The direction is only there for `rtl`.

```ts
type SoneMetadataParagraph = [
  lines: SoneMetadataLine[],
  width: number,
  height: number,
  direction?: "rtl",
];
```

### `SoneMetadataSegment`

Text in one style on one line.

The baseline is at `y + ascent`. `style` is an index into the root's
`styles`; without one, or at -1, the text has the style of its node. A gap
left by a tab stop has empty text, and `leader` is what fills it.

```ts
type SoneMetadataSegment = [
  text: string,
  x: number,
  y: number,
  width: number,
  height: number,
  ascent: number,
  style?: number,
  leader?: string,
];
```

### `SoneMetadataSides`

In the order CSS has them.

```ts
type SoneMetadataSides = [
  top: number,
  right: number,
  bottom: number,
  left: number,
];
```

### `SoneMetadataTransform`

What a point `(x, y)` becomes: `(a * x + c * y + e, b * x + d * y + f)`.

```ts
type SoneMetadataTransform = [
  a: number,
  b: number,
  c: number,
  d: number,
  e: number,
  f: number,
];
```

## Types

### `AbsoluteLength`

A length that does not depend on any text.

```ts
type AbsoluteLength =
  | number
  | `${number}${Exclude<LengthUnit, "em" | "rem">}`
  | `calc(${string})`;
```

### `AlignContent`

Flexbox align-content values

```ts
type AlignContent =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "space-between"
  | "space-around"
  | "space-evenly";
```

### `AlignItems`

```ts
type AlignItems =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "baseline";
```

### `BackgroundValue`

```ts
type BackgroundValue = PaintValue | PlacedBackground;
```

### `BlendMode`

How a node mixes with what is behind it, as in CSS `mix-blend-mode`.

```ts
type BlendMode =
  | "normal"
  | "multiply"
  | "screen"
  | "overlay"
  | "darken"
  | "lighten"
  | "color-dodge"
  | "color-burn"
  | "hard-light"
  | "soft-light"
  | "difference"
  | "exclusion"
  | "hue"
  | "saturation"
  | "color"
  | "luminosity"
  | "plus-lighter";
```

### `BorderStyle`

What the lines of a border or an outline look like.

```ts
type BorderStyle = "none" | "solid" | "dashed" | "dotted" | "double";
```

### `ColorValue`

A color as in CSS: a name, a hex number, `rgb()`, `oklch()` and all others.
Backgrounds, fills and texts also take a gradient.

```ts
type ColorValue = "transparent" | string;
```

### `CssShadowProperties`

A shadow as an object. CSS text such as `"0 1px 3px red"` works too.

- **`inset?: boolean`**
- **`offsetX: number`**
- **`offsetY: number`**
- **`blurRadius?: number`**
- **`spreadRadius?: number`**
- **`color?: string`**

### `DecorationStyle`

What a line along text looks like.

```ts
type DecorationStyle = "solid" | "double" | "dotted" | "dashed" | "wavy";
```

### `FontData`

A font file: a path, a URL, or its bytes.

```ts
type FontData = string | URL | Uint8Array | ArrayBuffer;
```

### `FontFile`

A font file that does not say itself what weight or style it is.

- **`src: FontData`**
- **`weight?: number | "normal" | "bold"`** 1 to 1000, where 400 is normal and 700 bold
- **`style?: "normal" | "italic" | "oblique"`**
- **`unicodeRange?: string`** The only characters to use it for, as in CSS. Others come from the other files of the family, or from the next font.

### `FontSource`

The file of a font family, or all of them.

```ts
type FontSource = FontData | FontFile | Array<FontData | FontFile>;
```

### `FontValue`

Font family: the name of a loaded font, or a generic one

```ts
type FontValue = "sans-serif" | "serif" | "monospace" | string;
```

### `GridAutoFlow`

Which way children without a place fill a grid.

```ts
type GridAutoFlow =
  | "row"
  | "column"
  | "dense"
  | "row dense"
  | "column dense";
```

### `GridSpan`

How many columns or rows to cover, without saying which.

```ts
type GridSpan = `span ${number}`;
```

### `GridTrack`

One or several tracks.

```ts
type GridTrack =
  | GridTrackSize
  | `repeat(${string})`
  | `${string} ${string}`;
```

### `GridTrackSize`

The size of a column or a row of a grid, as in CSS.

```ts
type GridTrackSize =
  | LengthPercentage
  | "auto"
  | "min-content"
  | "max-content"
  | `${number}fr`
  | `minmax(${string})`
  | `fit-content(${string})`;
```

### `Hyphens`

Whether lines can end at a soft hyphen, `"\u00ad"`, which then shows a hyphen:
- `manual` they can
- `none` they cannot

```ts
type Hyphens = "manual" | "none";
```

### `JustifyContent`

```ts
type JustifyContent =
  | "start"
  | "end"
  | "flex-start"
  | "flex-end"
  | "center"
  | "stretch"
  | "space-between"
  | "space-around"
  | "space-evenly";
```

### `Length`

Pixels as a number, or a CSS length. 1in is 96px.

```ts
type Length = number | `${number}${LengthUnit}` | `calc(${string})`;
```

### `LengthPercentage`

A length, or a share of the parent.

```ts
type LengthPercentage = Length | `${number}%`;
```

### `LengthUnit`

```ts
type LengthUnit =
  | "px"
  | "mm"
  | "cm"
  | "in"
  | "pt"
  | "pc"
  | "Q"
  | "em"
  | "rem";
```

### `LineBreak`

How strict lines are about what they begin with, as in CSS:
- `auto` what browsers do
- `loose` for short lines, as in newspapers: `々` and `…` can begin one
- `normal` like `loose`, but not before `々`, `…` and some others
- `strict` not before small kana, such as `っ` and `ー`, either
- `anywhere` after any letter, space or punctuation

```ts
type LineBreak = "auto" | "loose" | "normal" | "strict" | "anywhere";
```

### `OverflowWrap`

What happens to a word that is longer than its line, as in CSS:
- `break-word` divides it, which is the default here
- `anywhere` too, and a box around the text can get as narrow as a letter
- `normal` lets it run over the end

```ts
type OverflowWrap = "break-word" | "anywhere" | "normal";
```

### `PageSize`

A paper size, upright unless it is `landscape`, or a width and height.

```ts
type PageSize =
  | PaperName
  | `${PaperName} ${"portrait" | "landscape"}`
  | { width: AbsoluteLength; height: AbsoluteLength };
```

### `PaintValue`

A color, a CSS gradient, a photo or noise.

```ts
type PaintValue = ColorValue | GradientNode | PhotoNode | NoiseNode;
```

### `PaperName`

The papers of `@page` in CSS.

```ts
type PaperName = "A3" | "A4" | "A5" | "B4" | "B5" | "JIS-B4" | "JIS-B5" | "Letter" | "Legal" | "Ledger";
```

### `PlacedBackground`

An image in a background, with the parts of CSS `background` as fields.

- **`image: PaintValue`**
- **`size?: "cover" | "contain" | "auto" | LengthPercentage | string`** The width, or the width and height as in `"50% 20px"`. `auto` is a photo's own size. Without a size the image fills the box.
- **`position?: Length | string`**
- **`repeat?: Repeat | "repeat-x" | "repeat-y" | `${Repeat} ${Repeat}``** `space` and `round` only draw whole images. Two values are for across and down.

### `PositionX`

A place across a box: a side, a distance from the left, or a share.

```ts
type PositionX = LengthPercentage | "left" | "center" | "right";
```

### `PositionY`

A place down a box: a side, a distance from the top, or a share.

```ts
type PositionY = LengthPercentage | "top" | "center" | "bottom";
```

### `SoneHeaderFooter`

A header or footer value: either a static node (same on every page) or a
function that receives page info and returns a node (rendered per-page).

```ts
type SoneHeaderFooter = SoneNode | ((info: SonePageInfo) => SoneNode);
```

### `SonePageInfo`

Per-page information passed to dynamic header/footer functions.

- **`pageNumber: number`** 1-based page number
- **`totalPages: number`** Total number of pages in the document

### `TextAlign`

`start` is where lines begin, which is on the right for Arabic.

```ts
type TextAlign =
  | "left"
  | "right"
  | "center"
  | "justify"
  | "start"
  | "end";
```

### `TextJustify`

Where the lines of `.align("justify")` get wider:
- `inter-word` at the spaces, the default. A line without spaces stays as it is
- `inter-character` between all letters, for scripts without spaces between
  words, such as Khmer or Chinese

```ts
type TextJustify = "inter-word" | "inter-character";
```

### `TextWrap`

How a text wraps:
- `wrap` fills one line after the other
- `nowrap` keeps it on one line
- `balance` makes the lines about as long as each other, for headings
- `pretty` evens out the gaps of a whole paragraph (Knuth-Plass)

```ts
type TextWrap = "wrap" | "nowrap" | "balance" | "pretty";
```

### `Unit`

What a plain number stands for, such as the 12 of `.padding(12)`: a CSS unit,
or this many pixels.

```ts
type Unit = Exclude<LengthUnit, "em" | "rem"> | number;
```

### `WhiteSpaceCollapse`

What to do with spaces, tabs and line breaks, as in CSS:
- `preserve` keeps them all, like `white-space: pre-wrap`
- `collapse` turns any number of them into one space, like HTML
- `preserve-breaks` does too, but keeps line breaks, like `pre-line`
- `break-spaces` keeps them all, and those at the end of a line take up room

```ts
type WhiteSpaceCollapse =
  | "preserve"
  | "collapse"
  | "preserve-breaks"
  | "break-spaces";
```

### `WordBreak`

Where lines can end, as in CSS:
- `normal` after a word, which Khmer, Thai, Lao and Burmese have no spaces
  between, and after nearly every letter in Chinese and Japanese
- `break-all` after any letter, so that every line is full
- `keep-all` only at spaces and punctuation in these too. A part that is too
  long for a line still breaks as usual.

```ts
type WordBreak = "normal" | "break-all" | "keep-all";
```

### `YoloGranularity`

Controls how finely bounding boxes are emitted for text nodes.

- `"segment"` — one bbox per individual text run (word/glyph cluster)
- `"line"`    — one bbox per typeset line (union of its segments)
- `"block"`   — one bbox per paragraph block (union of its lines)
- `"node"`    — one bbox for the whole layout node (works for all types)

```ts
type YoloGranularity = "segment" | "line" | "block" | "node";
```

### `YoloNodeType`

Broad category used to filter which node types are included.

- `"text"`   — TextNode
- `"photo"`  — PhotoNode / ImageNode
- `"layout"` — Column, Row, Grid, Table, Path, ClipGroup, …

```ts
type YoloNodeType = "text" | "photo" | "layout";
```
