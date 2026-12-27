/**
 * The names that methods had in 1.4. Calling one says what to use instead: in
 * plain JavaScript the error would otherwise only be that it is not a function.
 */

function renamed(names: Record<string, string>): Record<string, () => never> {
  const methods = Object.entries(names).map(([name, use]) => [
    name,
    () => {
      throw new Error(`.${name}() has another name in Sone 2. Use ${use}.`);
    },
  ]);
  return Object.fromEntries(methods);
}

export const RENAMED_ANYWHERE = renamed({
  background: ".bg()",
  borderRadius: ".rounded()",
  borderSmoothing: ".cornerSmoothing()",
  cornerRadius: ".rounded()",
  huerotate: ".hueRotate()",
});

export const RENAMED_IN_SPANS = renamed({
  baseDir: ".direction()",
  textDir: ".direction()",
});

export const RENAMED_IN_TEXT = renamed({
  lineBreak: '.textWrap("pretty") for "knuth-plass", or .textWrap("wrap")',
  nowrap: '.textWrap("nowrap")',
  wrap: '.textWrap("wrap"), or .textWrap("nowrap") for .wrap(false)',
});

export const REMOVED_ANYWHERE: Record<string, () => never> = {
  apply() {
    throw new Error(
      ".apply() is gone in Sone 2. Call the method of each property, such as .width(100).padding(8).",
    );
  },
  boxSizing() {
    throw new Error(
      ".boxSizing() is gone in Sone 2. The size of a Text is without its padding and border, and that of anything else includes them. For a text in a box of an exact size, put it in a Column with the size and the padding.",
    );
  },
};

export const REMOVED_FROM_TEXT: Record<string, () => never> = {
  hyphenate() {
    throw new Error(
      '.hyphenate() is gone in Sone 2, which does not divide words. .textWrap("pretty") and .textWrap("balance") make the ends of lines more even.',
    );
  },
};

export const REMOVED_FROM_PHOTOS: Record<string, () => never> = {
  preserveAspectRatio() {
    throw new Error(
      "Photos keep their shape in Sone 2, so leave out .preserveAspectRatio(). To stretch one, set both its width and height.",
    );
  },
};

export const RENAMED_IN_TABLES = renamed({ spacing: ".cellSpacing()" });
