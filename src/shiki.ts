/**
 * Shiki syntax highlighting integration for Sone. It needs the `shiki` package,
 * version 3 or 4, which is not installed with Sone.
 *
 * Grammars and themes come from the `shiki` package. The native engine tokenizes
 * them where its result is known to be the same as Shiki's, and Shiki itself
 * does the rest.
 *
 * @example
 * ```ts
 * import { createSoneHighlighter } from "sone/shiki"
 *
 * const highlight = await createSoneHighlighter({
 *   themes: ["github-dark"],
 *   langs: ["typescript"],
 * })
 *
 * const codeBlock = highlight.Code(`const x = 1`, {
 *   lang: "typescript",
 *   theme: "github-dark",
 *   fontSize: 12,
 * })
 * ```
 */
import type { BundledLanguage, BundledTheme } from "shiki";
import { normalizeTheme, type ThemeRegistrationResolved } from "shiki/core";
import { bundledLanguages, bundledLanguagesInfo } from "shiki/langs";
import { bundledThemes } from "shiki/themes";
import { ready } from "./engine/load.ts";
import type { NativeEngine } from "./engine/types.ts";
import {
  Column,
  type ColumnNode,
  Span,
  Text,
  type TextProps,
} from "./nodes/index.ts";

// FontStyle bitmask values from shiki
const FONT_STYLE_ITALIC = 1;
const FONT_STYLE_BOLD = 2;
const FONT_STYLE_UNDERLINE = 4;

export interface SoneHighlighterOptions {
  themes: BundledTheme[];
  langs: BundledLanguage[];
}

export interface CodeOptions {
  lang: BundledLanguage;
  theme?: BundledTheme;
  /** Font size in pixels. Default: 12 */
  fontSize?: number;
  /** Font families in priority order. Default: ["monospace"] */
  fontFamily?: string[];
  /** Line height multiplier. Default: inherited */
  lineHeight?: TextProps["lineHeight"];
  /** Horizontal padding inside the code block. Default: 12 */
  paddingX?: number;
  /** Vertical padding inside the code block. Default: 8 */
  paddingY?: number;
}

export interface SoneHighlighter {
  /**
   * Render a syntax-highlighted code block as a Sone ColumnNode.
   * Each line becomes a Text row; each token becomes a styled Span.
   */
  Code(code: string, options: CodeOptions): ColumnNode;
}

type Token = [text: string, color: string, fontStyle: number];
type Named = { name: string };
type Tokenized = { lines: Token[][]; bg?: string };
interface Tokenizer {
  /** Whether a language, or one it brought along, was loaded. */
  has(lang: string): boolean;
  tokenize(code: string, lang: string, theme: string): Tokenized;
}

/**
 * Languages that the native tokenizer colored differently from Shiki in at least
 * one of our samples. Check again when updating the `shiki` crate.
 */
const SHIKI_ONLY = new Set(
  (
    "ara asm astro awk codeql git-commit haxe hjson hurl hxml jison lean less " +
    "markdown mdc mdx nushell po rst shellsession stata surrealql svelte vue " +
    "wit yaml"
  ).split(" "),
);

/** The identifier of a language given by that or by an alias. */
function languageId(lang: string): string {
  const language = bundledLanguagesInfo.find(
    ({ id, aliases }) => id === lang || aliases?.includes(lang),
  );
  return language?.id ?? lang;
}

const isNative = (lang: string) =>
  Object.hasOwn(bundledLanguages, lang) && !SHIKI_ONLY.has(languageId(lang));

/** Import definitions with their dependencies, each once. */
async function load<T extends Named>(
  kind: string,
  ids: string[],
  bundled: Record<string, () => Promise<{ default: unknown }>>,
): Promise<T[]> {
  const modules = await Promise.all(
    ids.map((id) => {
      if (!Object.hasOwn(bundled, id)) {
        throw new Error(`${kind} \`${id}\` is not included in Shiki.`);
      }
      return bundled[id]();
    }),
  );
  const all = modules.flatMap((module) => module.default as T | T[]);
  return [...new Map(all.map((item) => [item.name, item])).values()];
}

async function nativeTokenizer(
  Highlighter: NonNullable<NativeEngine["NativeHighlighter"]>,
  langs: string[],
  themeIds: string[],
): Promise<Tokenizer> {
  const [languages, rawThemes] = await Promise.all([
    load<Named & { aliases?: string[] }>("Language", langs, bundledLanguages),
    load<ThemeRegistrationResolved>("Theme", themeIds, bundledThemes),
  ]);
  const themes = rawThemes.map((raw) => {
    const theme = normalizeTheme(raw);
    // An empty list of scopes matches nothing, but the engine reads it as a
    // default for everything.
    const settings = theme.settings.filter(
      ({ scope }) => !Array.isArray(scope) || scope.length > 0,
    );
    return { ...theme, settings };
  });
  const highlighter = new Highlighter(JSON.stringify({ languages, themes }));

  const loaded = new Set(
    languages.flatMap(({ name, aliases = [] }) => [name, ...aliases]),
  );

  return {
    has: (lang) => loaded.has(lang),
    tokenize(code, lang, name) {
      const index = themes.findIndex((theme) => theme.name === name);
      if (index < 0) throw new Error(`Theme \`${name}\` was not loaded.`);
      const { bg, colorReplacements } = themes[index];
      const lines: Token[][] = JSON.parse(
        highlighter.tokens(code, lang === "plaintext" ? "text" : lang, index),
      );
      // The engine leaves out the empty line after a final line break.
      if (code.endsWith("\n")) lines.push([]);
      for (const token of lines.flat()) {
        // Shiki stands in a placeholder for colors that are not hex.
        token[1] = colorReplacements?.[token[1].toLowerCase()] ?? token[1];
      }
      return { lines, bg };
    },
  };
}

async function shikiTokenizer(
  langs: BundledLanguage[],
  themes: BundledTheme[],
): Promise<Tokenizer> {
  const { createHighlighter } = await import("shiki");
  const highlighter = await createHighlighter({ themes, langs });
  return {
    has: (lang) => highlighter.getLoadedLanguages().includes(lang),
    tokenize(code, lang, theme) {
      const { tokens, fg, bg } = highlighter.codeToTokens(code, {
        lang: lang as BundledLanguage,
        theme: theme as BundledTheme,
      });
      const lines = tokens.map((line) =>
        line.map(
          ({ content, color, fontStyle }): Token => [
            content,
            color ?? fg ?? "#000000",
            Math.max(fontStyle ?? 0, 0),
          ],
        ),
      );
      return { lines, bg };
    },
  };
}

/**
 * Create a Sone-compatible syntax highlighter backed by Shiki.
 * Pre-loads the given themes and languages so that `Code()` is synchronous.
 * @example
 * const { Code } = await createSoneHighlighter({
 *   themes: ["github-dark"],
 *   langs: ["typescript"],
 * });
 * const png = await sone(Code("const a = 1;", { lang: "typescript" })).png();
 */
export async function createSoneHighlighter(
  options: SoneHighlighterOptions,
): Promise<SoneHighlighter> {
  const { langs, themes } = options;
  const { NativeHighlighter } = await ready();
  const nativeLangs = NativeHighlighter ? langs.filter(isNative) : [];
  const otherLangs = langs.filter((lang) => !nativeLangs.includes(lang));
  const [native, shiki] = await Promise.all([
    NativeHighlighter && nativeLangs.length > 0
      ? nativeTokenizer(NativeHighlighter, nativeLangs, themes)
      : undefined,
    otherLangs.length > 0 || nativeLangs.length === 0
      ? shikiTokenizer(otherLangs, themes)
      : undefined,
  ]);

  const requested = new Set(nativeLangs.map(languageId));
  const tokenizerFor = (lang: string): Tokenizer => {
    if (native && requested.has(languageId(lang))) return native;
    // Perhaps a language that came along with another, such as CSS with HTML.
    if (shiki?.has(lang)) return shiki;
    return (native?.has(lang) ? native : (shiki ?? native)) as Tokenizer;
  };

  const defaultTheme = themes[0];

  return {
    Code(
      code: string,
      {
        lang,
        theme = defaultTheme,
        fontSize = 12,
        fontFamily = ["monospace"],
        lineHeight,
        paddingX = 12,
        paddingY = 8,
      }: CodeOptions,
    ): ColumnNode {
      const { lines: tokens, bg } = tokenizerFor(lang).tokenize(
        code,
        lang,
        theme,
      );

      const lines = tokens.map((lineTokens) => {
        // Preserve empty lines with a zero-width space so the line has height
        if (lineTokens.length === 0) {
          const t = Text("\u200b")
            .font(...fontFamily)
            .size(fontSize);
          if (lineHeight != null) t.lineHeight(lineHeight);
          return t;
        }

        const spans = lineTokens.map(([text, color, fontStyle]) => {
          let span = Span(text).color(color);

          if (fontStyle & FONT_STYLE_ITALIC) span = span.style("italic");
          if (fontStyle & FONT_STYLE_BOLD) span = span.weight("bold");
          if (fontStyle & FONT_STYLE_UNDERLINE) span = span.underline(1);

          return span;
        });

        const t = Text(...spans)
          .font(...fontFamily)
          .size(fontSize)
          .textWrap("nowrap");
        if (lineHeight != null) t.lineHeight(lineHeight);
        return t;
      });

      const col = Column(...lines).padding(paddingY, paddingX);

      if (bg) {
        col.bg(bg);
      }

      return col;
    },
  };
}
