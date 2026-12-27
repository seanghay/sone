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

Lines end in the same places as in Chrome: after a word or a hyphen, and between the letters of Chinese and Japanese, but not before a comma or after an opening bracket. Khmer, Thai, Lao and Burmese have no spaces between words, so Sone looks the words up in a dictionary. Spans make no difference to most text, but in these languages a new one begins a new word, as with a name that is put into a sentence.

Some characters decide for themselves:

| Character | |
|---|---|
| `\n` | ends the line. Two of them leave a blank line |
| `\u00a0` | a space that no line ends at |
| `\u2060` | no line ends here |
| `\u200b` | a line can end here |
| `\u00ad` | a line can end here, and then shows a hyphen |

The methods have the names and values of CSS:

| Method | |
|---|---|
| `.textWrap("nowrap")` | keeps everything on one line, or a `Span` in one piece |
| `.textWrap("balance")` | makes the lines of a title about as long as each other |
| `.textWrap("pretty")` | makes the gaps of a whole paragraph more even |
| `.wordBreak("keep-all")` | ends lines only at spaces and punctuation, also in Khmer, Chinese and Japanese |
| `.wordBreak("break-all")` | ends lines after any letter |
| `.lineBreak("strict")` | begins no line with `ー` or a small letter of Japanese, such as `っ` |
| `.lineBreak("anywhere")` | ends lines after any character, for codes and keys |
| `.overflowWrap("normal")` | lets a word that is too long run over the end, instead of dividing it |

The dictionary can divide a name. This keeps it whole:

```javascript
const address = Text("ផ្លូវព្រះស៊ីសុវត្ថិ រាជធានីភ្នំពេញ").width(160).wordBreak("keep-all");
```

And this keeps an amount with its unit:

```javascript
const total = Text("In total ", Span("1 250 000 KHR").textWrap("nowrap"), " with tax").width(150);
```

## Hyphens

A line can end at a soft hyphen, `\u00ad`, which is only seen there:

```javascript
const law = Text("Inter\u00adnation\u00adal agree\u00adments").width(80);
```

Sone has no dictionaries to divide words with. The npm package [hyphen](https://www.npmjs.com/package/hyphen) puts soft hyphens into the words of many languages. `.hyphenateCharacter("=")` shows something else, and `.hyphens("none")` ignores them.

## Spaces and tabs

Sone keeps all spaces and line breaks. `.whiteSpaceCollapse("collapse")` treats them as HTML does, which helps with text from a template or a web page:

```javascript
const terms = Text(`
  Payment is due
  within 30 days.
`).whiteSpaceCollapse("collapse");
```

| `white-space` in CSS | In Sone |
|---|---|
| `normal` | `.whiteSpaceCollapse("collapse")` |
| `pre-wrap` | the default |
| `pre` | `.textWrap("nowrap")` |
| `pre-line` | `.whiteSpaceCollapse("preserve-breaks")` |
| `break-spaces` | `.whiteSpaceCollapse("break-spaces")` |

A tab goes to the next multiple of eight spaces, or of what `.tabSize(4)` or `.tabSize("2cm")` says. `.tabStops()` sets each place instead.

## Right to left

`.direction("rtl")` is for Arabic and Hebrew. The text then begins at the right, and Latin words and numbers in it are still read from the left. With `"auto"`, the first letter decides.

```javascript
const greeting = Text("שלום Dara, 25 ביולי").direction("rtl");
```

`.align("start")`, the default, and `.align("end")` depend on the direction, `"left"` and `"right"` do not. `.alignLast("center")` is for the last line of each paragraph.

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
