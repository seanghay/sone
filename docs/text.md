# Text

## Line height

`.lineHeight(1.5)` is one and a half times the font size. With a unit it is a distance, `"18pt"` for example, and stays the same for every line, also for those with larger letters or another font in them.

```javascript
const letter = Text("Dear Dara,\nThe boat race begins at nine.").size("12pt").lineHeight("18pt");
```

## Justified lines

`.align("justify")` makes all lines but the last as wide as the text, with wider spaces.

Khmer, Thai, Lao, Burmese, Chinese and Japanese have few spaces or none, so their lines can end early or have large holes. `.textJustify("inter-character")` gives all letters a little room instead. Marks and subscripts stay with their letter.

```javascript
const lake = Text("បឹងទន្លេសាបគឺជាបឹងទឹកសាបធំជាងគេនៅអាស៊ីអាគ្នេយ៍")
  .width(160)
  .align("justify")
  .textJustify("inter-character");
```

Set it for a whole document with `TextDefault(page).textJustify("inter-character")`.

## Where lines end

Lines end after a word. Khmer has no spaces between words, so Sone looks them up in a dictionary, which can divide a name. `.wordBreak("keep-all")` ends lines only at spaces:

```javascript
const address = Text("ផ្លូវព្រះស៊ីសុវត្ថិ រាជធានីភ្នំពេញ").width(160).wordBreak("keep-all");
```

A part that is too long for a line is still divided. `.textWrap("nowrap")` keeps everything on one line, `"balance"` makes the lines of a title about as long as each other, and `"pretty"` makes the gaps of a whole paragraph more even.

## On a line of a form

To fill in a form, place text by the line that its letters stand on. Then the size and the font do not matter:

```javascript
const form = Column(
  Path("M0 0H200").stroke("black").strokeWidth(1).position("absolute").left(80).top(60),
  Text("Sokha").size(16).position("absolute").left(84).baseline(58),
).size(320, 100);
```

`.baseline()` takes the place of `.top()`. It is measured from the top of the box that the text is in.

## Text that has to fit

`.autofit()` makes the letters of a text with a width and a height as large as fits. `.minSize()` and `.maxSize()` set limits, and `.minTextScale(0.8)` lets it make letters narrower first.

```javascript
const name = Text("A rather long name").size(24).width(120).height(32).maxLines(1).autofit();
```
