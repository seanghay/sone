import { readFile } from "node:fs/promises";
import { type BundledLanguage, createHighlighter } from "shiki";
import { describe, expect, test } from "vitest";
import type { ColumnNode, SpanNode, TextNode } from "../../src/nodes/index.ts";
import { createSoneHighlighter } from "../../src/shiki.ts";

/** What each line shows: every visible character with its color and style. */
type Look = string[][];

function lookOf(node: ColumnNode): Look {
  return (node.children as TextNode[]).map((line) =>
    (line.children as (SpanNode | string)[]).flatMap((span) => {
      if (typeof span === "string") return [];
      const { color, style, weight, underline } = span.props;
      const bits =
        (style === "italic" ? 1 : 0) +
        (weight === "bold" ? 2 : 0) +
        (underline ? 4 : 0);
      return visible(span.children, String(color), bits);
    }),
  );
}

const visible = (text: string, color: string, bits: number) =>
  [...text]
    .filter((character) => character.trim() !== "")
    .map((character) => `${character} ${color.toUpperCase()} ${bits}`);

const source = (path: string) =>
  readFile(new URL(`../../${path}`, import.meta.url), "utf8");

const VUE = `<template>\n  <a @click="go(1)">{{ x }}</a>\n</template>\n`;

describe("sone/shiki", () => {
  test("colors code exactly as Shiki does", async () => {
    const samples: [BundledLanguage, string][] = [
      ["typescript", (await source("src/css/gradient.ts")).slice(0, 8000)],
      [
        "rust",
        (await source("crates/sone-engine/src/engine/css/mod.rs")).slice(
          0,
          8000,
        ),
      ],
      ["json", await source("package.json")],
      ["yaml", await source(".github/workflows/tests.yaml")],
      ["markdown", (await source("README.md")).slice(0, 8000)],
      ["html", "<p class='a'>x &amp; y</p>\n<style>a { color: red }</style>"],
      ["vue", VUE],
      ["python", 'def f(x="ភាសា"):\r\n    return f"{x} 😀"\r\n\r\n'],
    ];
    const themes = ["github-dark", "nord", "laserwave"] as const;
    const options = { themes: [...themes], langs: samples.map(([l]) => l) };
    const [sone, shiki] = await Promise.all([
      createSoneHighlighter(options),
      createHighlighter(options),
    ]);
    for (const theme of themes) {
      for (const [lang, code] of samples) {
        const {
          tokens,
          bg,
          fg = "",
        } = shiki.codeToTokens(code, {
          lang,
          theme,
        });
        const node = sone.Code(code, { lang, theme });
        const expected = tokens.map((line) =>
          line.flatMap(({ content, color, fontStyle }) =>
            visible(content, color ?? fg, Math.max(fontStyle ?? 0, 0) & 7),
          ),
        );
        expect(lookOf(node), `${lang} in ${theme}`).toEqual(expected);
        expect(node.props.background).toEqual([bg]);
      }
    }
  });

  test("finds languages by alias and as part of another", async () => {
    const { Code } = await createSoneHighlighter({
      themes: ["github-dark"],
      langs: ["rust", "html", "vue"],
    });
    const colors = (lang: BundledLanguage, code: string) =>
      new Set(
        lookOf(Code(code, { lang }))
          .flat()
          .map((c) => c.split(" ")[1]),
      ).size;
    expect(colors("rs", 'let x = "a";')).toBeGreaterThan(1);
    expect(colors("css", "a { color: red; }")).toBeGreaterThan(1);
    expect(colors("vue", VUE)).toBeGreaterThan(1);
  });

  test("rejects languages and themes that are not loaded", async () => {
    const { Code } = await createSoneHighlighter({
      themes: ["github-dark"],
      langs: ["json"],
    });
    expect(() => Code("x", { lang: "rust" })).toThrow();
    expect(() => Code("1", { lang: "json", theme: "nord" })).toThrow();
    await expect(
      createSoneHighlighter({
        themes: ["github-dark"],
        langs: ["nope" as BundledLanguage],
      }),
    ).rejects.toThrow(/nope/);
  });
});
