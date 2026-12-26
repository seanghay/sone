/**
 * Changing the case of text, as CSS `text-transform` does.
 */
import type { SpanProps } from "../nodes/index.ts";

type Transform = NonNullable<SpanProps["textTransform"]>;

const LETTER = /\p{L}/u;
const IN_WORD = /[\p{L}\p{N}]/u;
/** These neither begin nor end a word: accents, and the one in "don't". */
const NEUTRAL = /[\p{M}'’]/u;

/** "ß" becomes "Ss" and not "SS". */
function titleCase(letter: string): string {
  const [first = "", ...rest] = letter.toUpperCase();
  return first + rest.join("").toLowerCase();
}

/**
 * Returns a function for the parts of a text in order, as a word can go on from
 * one span to the next.
 */
export function caseChanger(): (text: string, transform?: Transform) => string {
  let inWord = false;

  const capitalize = (text: string, change: boolean): string => {
    let out = "";
    for (const letter of text) {
      out +=
        change && !inWord && LETTER.test(letter) ? titleCase(letter) : letter;
      if (!NEUTRAL.test(letter)) inWord = IN_WORD.test(letter);
    }
    return out;
  };

  return (text, transform) => {
    const out = capitalize(text, transform === "capitalize");
    if (transform === "uppercase") return text.toUpperCase();
    if (transform === "lowercase") return text.toLowerCase();
    return out;
  };
}
