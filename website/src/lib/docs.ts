import type { MarkdownInstance } from "astro";
import { type PageId, pages } from "./site.ts";

type Module = MarkdownInstance<Record<string, unknown>>;
const modules = import.meta.glob<Module>(
  ["../../../docs/*.md", "../../../MIGRATION.md"],
  { eager: true },
);
const sources = import.meta.glob<string>(
  ["../../../docs/*.md", "../../../MIGRATION.md"],
  { eager: true, query: "?raw", import: "default" },
);

export const docs = pages.flatMap((page) => {
  if (!("source" in page)) return [];
  const file = `../../../${page.source}`;
  return [{ ...page, module: modules[file], text: sources[file] }];
});
export const getDoc = (id: PageId) => {
  const doc = docs.find((doc) => doc.id === id);
  if (!doc) throw new Error(`There is no page ${id}`);
  return doc;
};

/** Sections for the sidebar, without the parameters of functions. */
export const outline = (id: PageId) =>
  getDoc(id)
    .module.getHeadings()
    .filter(({ depth }) => depth === 2 || depth === 3)
    .map((heading) => ({
      ...heading,
      text: heading.text.replace(/\(.*$/, ""),
    }));
