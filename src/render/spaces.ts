import type { WhiteSpaceCollapse } from "../nodes/index.ts";

/** What always ends a line, unlike `\n`, which can be just a space. */
const FORCED = /[\f\v\u0085\u2028\u2029]/g;
const SPACES = /[ \t\n\f\v\u0085\u2028\u2029]+/g;

/**
 * Collapse the spaces, tabs and line breaks of a text, whatever parts it has, as
 * in [CSS](https://drafts.csswg.org/css-text-4/#white-space-rules). `null` is a
 * box.
 */
export function collapse(
  given: Array<string | null>,
  mode: WhiteSpaceCollapse,
): string[] {
  const texts = given.map((text) => text?.replace(/\r\n?/g, "\n") ?? "\ufffc");
  if (mode === "preserve" || mode === "break-spaces") {
    return texts.map((text) => text.replace(FORCED, "\n"));
  }

  const whole = texts.join("");
  const collapsed = mode === "collapse" ? /[ \t\n]/g : /[ \t]/g;
  // Spaces can go on from one part to the next: the first of them says what they
  // become, and the rest is nothing.
  const runs = new Map<number, string>();
  for (const { 0: spaces, index } of whole.matchAll(SPACES)) {
    const end = index + spaces.length;
    const breaks = spaces.replace(collapsed, "").replace(FORCED, "\n");
    // Next to a zero-width space, a line break is only one in the code.
    const zero = whole[index - 1] === "\u200b" || whole[end] === "\u200b";
    const isNothing = index === 0 || (zero && spaces.includes("\n"));
    runs.set(index, breaks || (isNothing ? "" : " "));
  }
  let start = 0;
  return texts.map((text) => {
    const from = start;
    start += text.length;
    return text.replace(SPACES, (_, at) => runs.get(from + at) ?? "");
  });
}
