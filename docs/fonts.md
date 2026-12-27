# Fonts

Sone never uses the fonts of the computer it runs on, so a document looks the same everywhere. Load each font once, before the first render:

```javascript
await Font.load("Inter", ["Inter-Regular.ttf", "Inter-Bold.ttf", "Inter-Italic.ttf"]);

const heading = Text("Hello").font("Inter").weight("bold");
```

TTF, OTF, WOFF and WOFF2 files work. A file can be a path, a URL or bytes.

## Weights and styles

List all files of a family under one name. Sone reads the weight and style of each from the file, so names and order do not matter, and `.weight()` and `.style()` pick between them. A variable font is one file for all weights.

Some files say the wrong thing about themselves. Correct them when you load them:

```javascript
await Font.load("Old", ["Old-Regular.ttf", { src: "Old-Bold.ttf", weight: 700 }]);
```

If there is no file for bold or italic, Sone makes the letters thicker or slants them, and warns you.

## Several languages

Every font you load is also a fallback for letters that the others lack. Load one for each script:

```javascript
await Font.load("Inter", "Inter-Regular.ttf");
await Font.load("Khmer", "NotoSansKhmer.ttf");

const total = Text("Total សរុប").font("Inter");
```

To choose which fallback comes first, name them in order: `.font("Inter", "Khmer")`. All names have to be loaded, except generic ones such as `sans-serif`, which stand for the first font loaded.

If no font has a character, an empty box is drawn and a warning names it. This is often an emoji or a symbol. Load a font that has it, or draw it with a `Path` or a `Photo`.

## A font for some characters

With a `unicodeRange`, a file is only used for those characters. This sets the digits of a Khmer text in Moul, and everything else in Noto Sans:

```javascript
await Font.load("Khmer with Moul", [
  "NotoSansKhmer.ttf",
  { src: "Moul.ttf", unicodeRange: "U+17E0-17E9" },
]);

const date = Text("ថ្ងៃទី ២៤ ខែ ១១").font("Khmer with Moul");
```

Write it as in CSS, with commas between several: `"U+30-39, U+17E0-17E9"`.

## The same font for everything

`TextDefault` sets the font of all text inside it, and any other text style:

```javascript
const page = TextDefault(
  Column(Text("Title").size(24), Text("Some text")),
)
  .font("Inter", "Khmer")
  .size(12)
  .color("#222");
```

## Fonts for one renderer

`Font` is shared by everything in the process. `createSone()` gives you a `sone()` with fonts of its own, such as for each customer of a server. Create it once and keep it.

```javascript
const sone = await createSone({
  fonts: { Brand: ["Inter-Regular.ttf", "Inter-Bold.ttf"] },
});

const png = await sone(Text("Hello").font("Brand")).png();
```

## Features and axes

`.fontFeature("ss01")` turns on an OpenType feature, and `.tabularNums()`, `.smallCaps()` and `.fractions()` the usual ones. `.fontVariation("wdth", 75)` sets an axis of a variable font.
