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

export const REMOVED_FROM_PHOTOS: Record<string, () => never> = {
  preserveAspectRatio() {
    throw new Error(
      "Photos keep their shape in Sone 2, so leave out .preserveAspectRatio(). To stretch one, set both its width and height.",
    );
  },
};

export const RENAMED_IN_TABLES = renamed({ spacing: ".cellSpacing()" });
