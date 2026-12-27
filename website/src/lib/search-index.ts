import { docs } from "./docs.ts";
import { groups } from "./examples.ts";
import type { SearchItem } from "./search.ts";
import { pageHref, pages } from "./site.ts";

const plain = (markdown: string) =>
  markdown
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[`*]|<br>/g, "")
    .replace(/\s+/g, " ")
    .trim();
const short = (text: string) =>
  text.length > 150 ? `${text.slice(0, 147).replace(/\s+\S*$/, "")}…` : text;

/** Sections, in the order of the headings that Astro found, so that links work. */
function sections(text: string) {
  const result: string[][] = [];
  let isCode = false;
  for (const line of text.split("\n")) {
    if (line.startsWith("```")) isCode = !isCode;
    else if (!isCode && /^#{2,3} /.test(line)) result.push([]);
    else if (!isCode) result.at(-1)?.push(line);
  }
  return result;
}

export function searchIndex(): SearchItem[] {
  const items: SearchItem[] = pages.map(({ id, title, description }) => ({
    title,
    category: "Page",
    summary: description,
    href: pageHref(id),
  }));
  items.push({
    title: "Playground",
    category: "Tool",
    summary: "Write code and see what Sone draws.",
    href: "/playground",
  });
  for (const doc of docs) {
    const headings = doc.module
      .getHeadings()
      .filter(({ depth }) => depth === 2 || depth === 3);
    sections(doc.text).forEach((lines, index) => {
      const heading = headings[index];
      const href = `/${doc.id}#${heading.slug}`;
      const text = lines.find((line) => /^[A-Z`]/.test(line)) ?? "";
      items.push({
        title: heading.text.replace(/\(.*$/, ""),
        category: doc.title,
        summary: short(plain(text)) || doc.title,
        href,
        isDetail: doc.id === "api",
        terms: doc.id === "api" ? "" : plain(lines.join(" ")),
      });
      if (doc.id !== "api") return;
      for (const line of lines) {
        const method = /^- \*\*`(.+?)`\*\* ?(.*)$/.exec(line);
        if (!method) continue;
        items.push({
          title: method[1].replace(/\?:.*$|:.*$/, "").replace(/\(.*$/, "()"),
          category: heading.text.replace(/\(.*$/, ""),
          summary: short(plain(method[2])) || heading.text,
          href,
          isDetail: true,
        });
      }
    });
  }
  for (const group of groups) {
    for (const { name, title, text } of group.examples) {
      items.push({
        title,
        category: "Example",
        summary: plain(text),
        href: `/examples#${name}`,
        isDetail: true,
      });
    }
  }
  return items;
}
