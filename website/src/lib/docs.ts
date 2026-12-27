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

/** Sections for the sidebar. The reference has too many types to list them all. */
export function outline(id: PageId) {
  let section = "";
  return getDoc(id)
    .module.getHeadings()
    .flatMap((heading) => {
      if (heading.depth === 2) section = heading.text;
      if (heading.depth > 3) return [];
      if (
        heading.depth === 3 &&
        id === "api" &&
        /^(Metadata|Types)$/.test(section)
      )
        return [];
      return [{ ...heading, text: heading.text.replace(/\(.*$/, "") }];
    });
}
