export const siteDescription =
  "Sone is an open source layout engine for JavaScript. It turns plain functions into PDF, PNG, JPG, WebP and SVG, without a browser.";
export const repositoryUrl = "https://github.com/seanghay/sone";
/** What to install. While 2.0 is in beta, npm gives 1.4 without the tag. */
export const packageName = "sone@next";

export const pages = [
  {
    id: "introduction",
    group: "start",
    title: "Introduction",
    description: siteDescription,
  },
  {
    id: "examples",
    group: "start",
    title: "Examples",
    description: "What Sone can draw, and the code of each picture.",
  },
  {
    id: "fonts",
    group: "guides",
    title: "Fonts",
    description:
      "Load fonts, mix languages, and find letters that are missing.",
    source: "docs/fonts.md",
  },
  {
    id: "text",
    group: "guides",
    title: "Text",
    description:
      "Line height, justified lines, line breaks, and text on the lines of a form.",
    source: "docs/text.md",
  },
  {
    id: "pages",
    group: "guides",
    title: "Pages and PDF",
    description:
      "Page sizes, headers and footers, page breaks, links and bookmarks.",
    source: "docs/pages.md",
  },
  {
    id: "tables",
    group: "guides",
    title: "Tables",
    description:
      "Column widths, lines, cells over several columns, and long tables.",
    source: "docs/tables.md",
  },
  {
    id: "browsers",
    group: "guides",
    title: "Browsers and edge",
    description: "WebAssembly, bundlers, Next.js and Cloudflare Workers.",
    source: "docs/browsers.md",
  },
  {
    id: "api",
    group: "reference",
    title: "API",
    description: "Every function, method and option.",
    source: "docs/api.md",
  },
  {
    id: "migration",
    group: "reference",
    title: "From 1.4 to 2.0",
    description:
      "What to change in your code, and what looks different without an error.",
    source: "MIGRATION.md",
  },
] as const;

export type PageId = (typeof pages)[number]["id"];
export const pageHref = (id: PageId) =>
  id === "introduction" ? "/" : `/${id}`;

export interface Heading {
  depth: number;
  slug: string;
  text: string;
}
