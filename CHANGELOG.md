# Changelog

Notable changes to Sone. Versions follow [semantic versioning](https://semver.org). For versions before 2.0, see the [GitHub releases](https://github.com/seanghay/sone/releases).

## 2.0.0 (unreleased)

Sone has a new engine, written in Rust on Skia and Taffy. It replaces `skia-canvas` and Yoga.

### Added

- Every output format in browsers and edge runtimes, through WebAssembly.
- Prebuilt native engines for macOS (arm64, x64), Windows (x64) and Linux with glibc (arm64, x64).
- `.minSize()` and `.maxSize()` limit the font size `.autofit()` picks, and `.paragraphSpacing()` adds space between paragraphs.
- `.textScale()` condenses or widens letters, `.fontVariation()` sets the axes of variable fonts, and `.letterSpacing()` accepts sizes such as `"-0.02em"`. `.minTextScale()` lets `.autofit()` condense text before shrinking it.
- `createSone({ fonts })` creates a renderer with fonts of its own, separate from `Font`.
- `configureSkia()` to choose an engine or say where `sone.wasm` is, and `getSkia()` for drawing by hand.
- `SoneCanvas` and `SonePath`, and the `ExportOptions`, `OutputFormat` and `FontSource` types.

### Changed

- **Breaking:** system fonts are never used and none are bundled. Rendering text before calling `Font.load()` throws an error.
- **Breaking:** `.canvas()` and `.pages()` return a `SoneCanvas` instead of a `skia-canvas` one.
- **Breaking:** `.direction()` sets the text direction, `ltr` or `rtl`. Use `.flexDirection()` for the flex direction.
- **Breaking:** `.huerotate()` is now `.hueRotate()`.
- **Breaking:** the exported type `Required` is now `NonUndefined`.
- **Breaking:** metadata has a compact shape that repeats nothing. It is five to nine times smaller, and `JSON.stringify()` now works on it. Boxes are `[x, y, width, height]` in `box`, text is in `paragraphs`, and span styles are listed once in `styles` on the root. The `SoneMetadata` types describe it, and text props equal to `TEXT_DEFAULTS` are left out.
- **Breaking:** some lines break in different places, mostly in Khmer, and some rows with wrapped text are taller instead of overflowing.
- Layout, drawing and encoding run off the main thread in Node.js, so rendering a long document no longer holds up a server.
- PNG images with up to 256 colors are written with a palette, and opaque ones without an alpha channel. The pixels are the same, and the files are often much smaller.

### Removed

- **Breaking:** hyphenation, including `.hyphenate()`.
- **Breaking:** internal functions that were exported by accident, such as `compile`, `calculateLayout`, `renderer` and `findFonts`.

### Fixed

- `.autofit()` with `.nowrap()` and an ellipsis shrinks the text instead of showing a very large `…`.
- A table with `spacing` no longer fails when a row contains an empty child.
- `toYoloDataset()` and `toCocoDataset()` no longer count every `Span` as a class of its own, which shifted the class numbers.

### Security

- The size of a rasterized SVG is capped at 8192 pixels a side, so that a small file cannot use up all memory.
